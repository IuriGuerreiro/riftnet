mod controller;
pub mod dto;
pub mod image;
pub mod image_store;
pub mod models;
pub mod repository;
pub mod service;

use axum::extract::DefaultBodyLimit;
use axum::routing::{get, put};
use axum::{Extension, Router};
use image::ProfileImage;

use crate::app::AppState;

pub fn routes() -> Router<AppState> {
    let images = put(controller::put_image)
        .layer(DefaultBodyLimit::max(image::MAX_IMAGE_BYTES))
        .delete(controller::delete_image);
    Router::new()
        .route("/me", get(controller::get_me).patch(controller::update_me))
        .route(
            "/me/avatar",
            images.clone().layer(Extension(ProfileImage::Avatar)),
        )
        .route("/me/banner", images.layer(Extension(ProfileImage::Banner)))
        .route("/users/{id}", get(controller::get_user))
        .route("/users/{id}/avatar/{hash}", get(controller::get_avatar))
        .route("/users/{id}/banner/{hash}", get(controller::get_banner))
        .route("/me/username", put(controller::set_username))
        .route("/users/search", get(controller::search_users))
}
