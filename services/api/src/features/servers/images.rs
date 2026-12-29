use std::time::Duration;

use axum::{
    Extension, Json, Router,
    body::Body,
    extract::{Path, State},
    http::StatusCode,
    routing::{get, put},
};

use super::{permissions::Permission, service::require};
use crate::{
    app::AppState,
    common::{error::ApiError, middleware::auth::AuthUser, upload::read_body},
    features::users::{
        dto::ImageUrlDto,
        image::{MAX_IMAGE_BYTES, ProfileImage},
        image_store::ImageOwner,
    },
};

pub(super) fn routes() -> Router<AppState> {
    let write = put(upload).delete(remove);
    Router::new()
        .route(
            "/servers/{server_id}/icon",
            write.clone().layer(Extension(ProfileImage::Avatar)),
        )
        .route(
            "/servers/{server_id}/banner",
            write.layer(Extension(ProfileImage::Banner)),
        )
        .route(
            "/servers/{server_id}/icon/{hash}",
            get(view).layer(Extension(ProfileImage::Avatar)),
        )
        .route(
            "/servers/{server_id}/banner/{hash}",
            get(view).layer(Extension(ProfileImage::Banner)),
        )
}

async fn upload(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Extension(kind): Extension<ProfileImage>,
    body: Body,
) -> Result<StatusCode, ApiError> {
    require(
        &state.servers.standing(auth.user_id, id).await?,
        Permission::ManageServer,
    )?;
    state.limiter.check_for(
        "server_image:user",
        auth.user_id,
        10,
        Duration::from_secs(3600),
    )?;
    let _slot = state.images.slot(auth.user_id).await?;
    let data = read_body(body, MAX_IMAGE_BYTES).await.map_err(|e| {
        e.into_api(|| ApiError::bad_request("file_too_large", "Choose an image up to 8 MB"))
    })?;
    let owner = ImageOwner::Server(id);
    let hash = state.images.upload(owner, kind, data).await?;
    if let Err(error) = change(&state, auth.user_id, id, kind, Some(&hash)).await {
        state.images.delete_files(owner, kind, &hash).await;
        return Err(error);
    }
    Ok(StatusCode::NO_CONTENT)
}

async fn remove(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Extension(kind): Extension<ProfileImage>,
) -> Result<StatusCode, ApiError> {
    state
        .limiter
        .per_minute("server_image_delete:user", auth.user_id, 30)?;
    change(&state, auth.user_id, id, kind, None).await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn change(
    state: &AppState,
    user_id: i64,
    id: i64,
    kind: ProfileImage,
    hash: Option<&[u8]>,
) -> Result<(), ApiError> {
    // INVARIANT: recheck permission under the server lock after the upload, before publishing it.
    let (mut edit, _) = state
        .servers
        .edit(user_id, id, Permission::ManageServer)
        .await?;
    let old = edit.swap_image(kind, hash).await?;
    state.servers.finish(edit, id).await?;
    if let Some(old) = old {
        state
            .images
            .delete_files(ImageOwner::Server(id), kind, &old)
            .await;
    }
    Ok(())
}

async fn view(
    auth: AuthUser,
    State(state): State<AppState>,
    Path((id, hash)): Path<(i64, String)>,
    Extension(kind): Extension<ProfileImage>,
) -> Result<Json<ImageUrlDto>, ApiError> {
    let (icon, banner) = state
        .servers
        .repo
        .member_images(id, auth.user_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    let current = match kind {
        ProfileImage::Avatar => icon,
        ProfileImage::Banner => banner,
    };
    if current.as_deref() != Some(&hash) {
        return Err(ApiError::NotFound);
    }
    let width = kind.sizes()[0].0;
    let url = state
        .images
        .url(ImageOwner::Server(id), kind, &hash, width)
        .await?;
    Ok(Json(ImageUrlDto { url }))
}
