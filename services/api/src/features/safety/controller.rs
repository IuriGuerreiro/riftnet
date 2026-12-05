use std::time::Duration;

use axum::Json;
use axum::extract::{Path, State};
use axum::http::StatusCode;

use super::dto::{BlockDto, ReportBody, parse_id};
use super::service::ReportInput;
use crate::app::AppState;
use crate::common::error::ApiError;
use crate::common::middleware::auth::AuthUser;
use crate::common::user_limits::REPORT;

const MINUTE: Duration = Duration::from_secs(60);
const BLOCKS_PER_MINUTE: u32 = 30;

pub async fn list(
    auth: AuthUser,
    State(state): State<AppState>,
) -> Result<Json<Vec<BlockDto>>, ApiError> {
    let blocks = state.safety.list_blocks(auth.user_id).await?;
    Ok(Json(blocks.into_iter().map(Into::into).collect()))
}

pub async fn block(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(user_id): Path<i64>,
) -> Result<Json<BlockDto>, ApiError> {
    state.limiter.check(
        &format!("block:user:{}", auth.user_id),
        BLOCKS_PER_MINUTE,
        MINUTE,
    )?;
    Ok(Json(
        state.safety.block(auth.user_id, user_id).await?.into(),
    ))
}

pub async fn unblock(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(user_id): Path<i64>,
) -> Result<StatusCode, ApiError> {
    state.limiter.check(
        &format!("block:user:{}", auth.user_id),
        BLOCKS_PER_MINUTE,
        MINUTE,
    )?;
    state.safety.unblock(auth.user_id, user_id).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn report(
    auth: AuthUser,
    State(state): State<AppState>,
    Json(body): Json<ReportBody>,
) -> Result<StatusCode, ApiError> {
    state.user_limits.hit(REPORT, auth.user_id).await?;
    let message = match (&body.conversation_id, &body.message_id) {
        (Some(conversation), Some(message)) => Some((parse_id(conversation)?, parse_id(message)?)),
        (None, None) => None,
        _ => {
            return Err(ApiError::bad_request(
                "bad_message",
                "send both conversation_id and message_id, or neither",
            ));
        }
    };
    let input = ReportInput {
        target_id: parse_id(&body.user_id)?,
        message,
        reason: body.reason,
        note: body.note,
        also_block: body.block,
    };
    state.safety.report(auth.user_id, input).await?;
    Ok(StatusCode::NO_CONTENT)
}
