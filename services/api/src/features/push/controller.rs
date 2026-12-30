use std::time::Duration;

use axum::{Json, extract::State, http::StatusCode};

use super::models::RegisterPush;
use crate::app::AppState;
use crate::common::{error::ApiError, middleware::auth::AuthUser};

pub async fn register(
    auth: AuthUser,
    State(state): State<AppState>,
    Json(req): Json<RegisterPush>,
) -> Result<StatusCode, ApiError> {
    state
        .limiter
        .check_for("push:user", auth.user_id, 30, Duration::from_secs(60))?;
    state
        .push
        .register(auth.device_id, &req.token, req.preview)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn unregister(
    auth: AuthUser,
    State(state): State<AppState>,
) -> Result<StatusCode, ApiError> {
    state.push.unregister(auth.device_id).await?;
    Ok(StatusCode::NO_CONTENT)
}
