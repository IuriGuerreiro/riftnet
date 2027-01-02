use super::dto::{ChannelInput, MembersPage, MembersQuery, NameInput, NicknameInput, ServerInvite};
use super::models::{Channel, CreatedServer, Server, ServerMembership};
use crate::{
    app::AppState,
    common::{error::ApiError, middleware::auth::AuthUser},
};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::StatusCode,
};
use std::time::Duration;

pub async fn create(
    auth: AuthUser,
    State(state): State<AppState>,
    Json(body): Json<NameInput>,
) -> Result<(StatusCode, Json<CreatedServer>), ApiError> {
    state.limiter.check(
        &format!("server_create:user:{}", auth.user_id),
        20,
        Duration::from_secs(3600),
    )?;
    let created = state.servers.create(auth.user_id, &body.name).await?;
    Ok((StatusCode::CREATED, Json(created)))
}

pub async fn list(
    auth: AuthUser,
    State(state): State<AppState>,
) -> Result<Json<Vec<ServerMembership>>, ApiError> {
    Ok(Json(state.servers.list(auth.user_id).await?))
}

pub async fn list_channels(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(server_id): Path<i64>,
) -> Result<Json<Vec<Channel>>, ApiError> {
    Ok(Json(
        state.servers.list_channels(auth.user_id, server_id).await?,
    ))
}

pub async fn invite(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(server_id): Path<i64>,
) -> Result<Json<ServerInvite>, ApiError> {
    Ok(Json(ServerInvite {
        token: state.servers.invite(auth.user_id, server_id).await?,
    }))
}

pub async fn revoke_invite(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(server_id): Path<i64>,
) -> Result<StatusCode, ApiError> {
    state.servers.revoke_invite(auth.user_id, server_id).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn join(
    auth: AuthUser,
    State(state): State<AppState>,
    Json(body): Json<ServerInvite>,
) -> Result<Json<Server>, ApiError> {
    state
        .limiter
        .per_minute("server_join:user", auth.user_id, 30)?;
    Ok(Json(state.servers.join(auth.user_id, &body.token).await?))
}

pub async fn rename(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(server_id): Path<i64>,
    Json(body): Json<NameInput>,
) -> Result<Json<Server>, ApiError> {
    state
        .limiter
        .per_minute("server_rename:user", auth.user_id, 30)?;
    Ok(Json(
        state
            .servers
            .rename(auth.user_id, server_id, &body.name)
            .await?,
    ))
}

pub async fn create_channel(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(server_id): Path<i64>,
    Json(body): Json<ChannelInput>,
) -> Result<(StatusCode, Json<Channel>), ApiError> {
    state
        .limiter
        .per_minute("channel_create:user", auth.user_id, 30)?;
    let access = body.access()?;
    let channel = state
        .servers
        .create_channel_in(
            auth.user_id,
            server_id,
            &body.name,
            access,
            body.category_id
                .as_deref()
                .map(str::parse)
                .transpose()
                .map_err(|_| ApiError::bad_request("bad_id", "Invalid category ID"))?,
        )
        .await?;
    Ok((StatusCode::CREATED, Json(channel)))
}

pub async fn update_channel(
    auth: AuthUser,
    State(state): State<AppState>,
    Path((server_id, channel_id)): Path<(i64, i64)>,
    Json(body): Json<ChannelInput>,
) -> Result<Json<Channel>, ApiError> {
    state
        .limiter
        .per_minute("channel_update:user", auth.user_id, 30)?;
    let access = body.access()?;
    let channel = state
        .servers
        .update_channel(auth.user_id, server_id, channel_id, &body.name, access)
        .await?;
    Ok(Json(channel))
}

pub async fn delete_channel(
    auth: AuthUser,
    State(state): State<AppState>,
    Path((server_id, channel_id)): Path<(i64, i64)>,
) -> Result<StatusCode, ApiError> {
    state
        .limiter
        .per_minute("channel_delete:user", auth.user_id, 30)?;
    state
        .servers
        .delete_channel(auth.user_id, server_id, channel_id)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn kick_member(
    auth: AuthUser,
    State(state): State<AppState>,
    Path((server_id, user_id)): Path<(i64, i64)>,
) -> Result<StatusCode, ApiError> {
    state
        .limiter
        .per_minute("server_kick:user", auth.user_id, 30)?;
    state
        .servers
        .kick_member(auth.user_id, server_id, user_id)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn list_members(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(server_id): Path<i64>,
    Query(query): Query<MembersQuery>,
) -> Result<Json<MembersPage>, ApiError> {
    Ok(Json(
        state
            .servers
            .list_members(auth.user_id, server_id, query.after_id)
            .await?
            .into(),
    ))
}

pub async fn set_nickname(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(server_id): Path<i64>,
    Json(body): Json<NicknameInput>,
) -> Result<StatusCode, ApiError> {
    state
        .limiter
        .per_minute("server_nickname:user", auth.user_id, 20)?;
    state
        .servers
        .set_nickname(auth.user_id, server_id, &body.nickname)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn ban_member(
    auth: AuthUser,
    State(state): State<AppState>,
    Path((server_id, user_id)): Path<(i64, i64)>,
) -> Result<StatusCode, ApiError> {
    state
        .limiter
        .per_minute("server_ban:user", auth.user_id, 30)?;
    state
        .servers
        .ban_member(auth.user_id, server_id, user_id)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}
pub async fn leave(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(server_id): Path<i64>,
) -> Result<StatusCode, ApiError> {
    state
        .limiter
        .per_minute("server_leave:user", auth.user_id, 30)?;
    state.servers.leave(auth.user_id, server_id).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn unban_member(
    auth: AuthUser,
    State(state): State<AppState>,
    Path((server_id, user_id)): Path<(i64, i64)>,
) -> Result<StatusCode, ApiError> {
    state
        .limiter
        .per_minute("server_unban:user", auth.user_id, 30)?;
    state
        .servers
        .unban_member(auth.user_id, server_id, user_id)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}
pub async fn list_bans(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(server_id): Path<i64>,
    Query(query): Query<MembersQuery>,
) -> Result<Json<MembersPage>, ApiError> {
    Ok(Json(
        state
            .servers
            .list_bans(auth.user_id, server_id, query.after_id)
            .await?
            .into(),
    ))
}
