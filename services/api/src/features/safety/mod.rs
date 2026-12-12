mod controller;
pub mod dto;
pub mod guard;
pub mod models;
pub mod repository;
pub mod service;

use axum::Router;
use axum::routing::{get, post, put};

use crate::app::AppState;

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/blocks", get(controller::list))
        .route(
            "/blocks/{user_id}",
            put(controller::block).delete(controller::unblock),
        )
        .route("/reports", post(controller::report))
}
