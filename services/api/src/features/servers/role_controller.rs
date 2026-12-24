use super::dto::{NewRoleInput, RoleChangesInput, RoleOrderInput};
use super::models::Role;
use crate::{
    app::AppState,
    common::{error::ApiError, middleware::auth::AuthUser},
};
use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
};

const PER_MINUTE: u32 = 60;

fn limit(state: &AppState, auth: &AuthUser) -> Result<(), ApiError> {
    state
        .limiter
        .per_minute("server_roles:user", auth.user_id, PER_MINUTE)
}

pub async fn list(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(server_id): Path<i64>,
) -> Result<Json<Vec<Role>>, ApiError> {
    Ok(Json(
        state.servers.list_roles(auth.user_id, server_id).await?,
    ))
}

pub async fn create(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(server_id): Path<i64>,
    Json(body): Json<NewRoleInput>,
) -> Result<(StatusCode, Json<Role>), ApiError> {
    limit(&state, &auth)?;
    let role = state
        .servers
        .create_role(auth.user_id, server_id, body.into())
        .await?;
    Ok((StatusCode::CREATED, Json(role)))
}

pub async fn update(
    auth: AuthUser,
    State(state): State<AppState>,
    Path((server_id, role_id)): Path<(i64, i64)>,
    Json(body): Json<RoleChangesInput>,
) -> Result<Json<Role>, ApiError> {
    limit(&state, &auth)?;
    let role = state
        .servers
        .update_role(auth.user_id, server_id, role_id, body.into())
        .await?;
    Ok(Json(role))
}

pub async fn delete(
    auth: AuthUser,
    State(state): State<AppState>,
    Path((server_id, role_id)): Path<(i64, i64)>,
) -> Result<StatusCode, ApiError> {
    limit(&state, &auth)?;
    state
        .servers
        .delete_role(auth.user_id, server_id, role_id)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn order(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(server_id): Path<i64>,
    Json(body): Json<RoleOrderInput>,
) -> Result<Json<Vec<Role>>, ApiError> {
    limit(&state, &auth)?;
    let roles = state
        .servers
        .order_roles(auth.user_id, server_id, body.ids()?)
        .await?;
    Ok(Json(roles))
}

pub async fn assign(
    auth: AuthUser,
    State(state): State<AppState>,
    Path((server_id, user_id, role_id)): Path<(i64, i64, i64)>,
) -> Result<StatusCode, ApiError> {
    limit(&state, &auth)?;
    state
        .servers
        .assign_role(auth.user_id, server_id, user_id, role_id)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn unassign(
    auth: AuthUser,
    State(state): State<AppState>,
    Path((server_id, user_id, role_id)): Path<(i64, i64, i64)>,
) -> Result<StatusCode, ApiError> {
    limit(&state, &auth)?;
    state
        .servers
        .unassign_role(auth.user_id, server_id, user_id, role_id)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}
