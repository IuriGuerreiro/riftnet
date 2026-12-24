use axum::Json;
use axum::extract::{FromRequestParts, Path, State};
use axum::http::{StatusCode, header, request::Parts};
use axum::response::IntoResponse;

use super::models::{Bot, KeyMetadata};
use crate::app::AppState;
use crate::common::error::ApiError;
use crate::common::middleware::auth::{AuthUser, bearer_token};
use crate::features::servers::models::{Channel, ServerMembership};

#[derive(serde::Deserialize)]
pub struct NameInput {
    pub name: String,
}

pub struct BotOwner(i64);

impl FromRequestParts<AppState> for BotOwner {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, ApiError> {
        let auth = AuthUser::from_request_parts(parts, state).await?;
        if state.auth.is_device_revoked(auth.device_id).await? {
            return Err(ApiError::Unauthorized("session_revoked"));
        }
        Ok(Self(auth.user_id))
    }
}

pub struct SignedInBot(Bot);

impl FromRequestParts<AppState> for SignedInBot {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, ApiError> {
        let bot = state.bots.authenticate(bearer_token(parts)?).await?;
        state.limiter.per_minute("bot_http:bot", bot.id, 120)?;
        Ok(Self(bot))
    }
}

pub async fn create_bot(
    BotOwner(owner): BotOwner,
    State(state): State<AppState>,
    Json(body): Json<NameInput>,
) -> Result<(StatusCode, Json<Bot>), ApiError> {
    state.limiter.per_minute("bot_create:user", owner, 10)?;
    let bot = state.bots.create(owner, &body.name).await?;
    Ok((StatusCode::CREATED, Json(bot)))
}

pub async fn list_bots(
    BotOwner(owner): BotOwner,
    State(state): State<AppState>,
) -> Result<Json<Vec<Bot>>, ApiError> {
    Ok(Json(state.bots.list(owner).await?))
}

pub async fn issue_key(
    BotOwner(owner): BotOwner,
    State(state): State<AppState>,
    Path(bot_id): Path<i64>,
    Json(body): Json<NameInput>,
) -> Result<impl IntoResponse, ApiError> {
    state.limiter.per_minute("bot_key_issue:user", owner, 10)?;
    let issued = state.bots.issue_key(owner, bot_id, &body.name).await?;
    Ok((
        StatusCode::CREATED,
        [(header::CACHE_CONTROL, "no-store")],
        Json(issued),
    ))
}

pub async fn list_keys(
    BotOwner(owner): BotOwner,
    State(state): State<AppState>,
    Path(bot_id): Path<i64>,
) -> Result<Json<Vec<KeyMetadata>>, ApiError> {
    Ok(Json(state.bots.list_keys(owner, bot_id).await?))
}

pub async fn revoke_key(
    BotOwner(owner): BotOwner,
    State(state): State<AppState>,
    Path((bot_id, key_id)): Path<(i64, i64)>,
) -> Result<StatusCode, ApiError> {
    state.bots.revoke_key(owner, bot_id, key_id).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn add_to_server(
    BotOwner(owner): BotOwner,
    State(state): State<AppState>,
    Path((bot_id, server_id)): Path<(i64, i64)>,
) -> Result<StatusCode, ApiError> {
    state.limiter.per_minute("bot_server:user", owner, 30)?;
    state.bots.add_to_server(owner, bot_id, server_id).await?;
    state.servers.notify_updated(server_id).await;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn remove_from_server(
    BotOwner(owner): BotOwner,
    State(state): State<AppState>,
    Path((bot_id, server_id)): Path<(i64, i64)>,
) -> Result<StatusCode, ApiError> {
    state.limiter.per_minute("bot_server:user", owner, 30)?;
    state.bots.require_owner(owner, bot_id).await?;
    state.servers.leave(bot_id, server_id).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn list_bot_servers(
    BotOwner(owner): BotOwner,
    State(state): State<AppState>,
    Path(bot_id): Path<i64>,
) -> Result<Json<Vec<ServerMembership>>, ApiError> {
    state.bots.require_owner(owner, bot_id).await?;
    Ok(Json(state.servers.list(bot_id).await?))
}

pub async fn bot_me(SignedInBot(bot): SignedInBot) -> impl IntoResponse {
    ([(header::CACHE_CONTROL, "no-store")], Json(bot))
}

pub async fn my_servers(
    SignedInBot(bot): SignedInBot,
    State(state): State<AppState>,
) -> Result<Json<Vec<ServerMembership>>, ApiError> {
    Ok(Json(state.servers.list(bot.id).await?))
}

pub async fn my_channels(
    SignedInBot(bot): SignedInBot,
    State(state): State<AppState>,
    Path(server_id): Path<i64>,
) -> Result<Json<Vec<Channel>>, ApiError> {
    Ok(Json(state.servers.list_channels(bot.id, server_id).await?))
}
