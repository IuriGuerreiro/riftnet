pub mod bus;
mod content;
mod controller;
pub mod fcm;
pub mod models;
pub mod repository;
pub mod service;
pub mod shown;

use axum::{Router, routing::put};

use crate::app::AppState;

pub fn routes() -> Router<AppState> {
    Router::new().route(
        "/me/push",
        put(controller::register).delete(controller::unregister),
    )
}
