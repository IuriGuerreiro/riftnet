use axum::Json;
use axum::extract::{Query, State};
use serde::Deserialize;

use super::models::EmbedPreview;
use crate::app::AppState;
use crate::common::{error::ApiError, middleware::auth::AuthUser};

#[derive(Deserialize)]
pub struct PreviewQuery {
    url: String,
}

pub async fn preview(
    auth: AuthUser,
    State(state): State<AppState>,
    Query(query): Query<PreviewQuery>,
) -> Result<Json<EmbedPreview>, ApiError> {
    state
        .limiter
        .per_minute("embed_preview:user", auth.user_id, 120)?;
    Ok(Json(state.embeds.preview(&query.url).await?))
}
