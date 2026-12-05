mod controller;
pub mod dto;
pub mod metrics;
pub mod models;
pub mod passwords;
pub mod repository;
pub mod service;
pub mod tokens;

use axum::Router;
use axum::routing::{delete, get, post};

use crate::app::AppState;

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/auth/register", post(controller::register))
        .route("/auth/login", post(controller::login))
        .route("/auth/refresh", post(controller::refresh))
        .route("/auth/logout", post(controller::logout))
        .route("/auth/password", post(controller::change_password))
        .route(
            "/auth/sessions",
            get(controller::list_sessions).delete(controller::revoke_other_sessions),
        )
        .route("/auth/sessions/{id}", delete(controller::revoke_session))
}
