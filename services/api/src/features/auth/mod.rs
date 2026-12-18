mod controller;
pub mod dto;
pub mod id_token;
pub mod metrics;
pub mod models;
pub mod oauth;
pub mod oauth_repo;
pub mod oauth_service;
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
        .route("/auth/password/forgot", post(controller::forgot_password))
        .route("/auth/password/reset", post(controller::reset_password))
        .route("/auth/account", get(controller::account))
        .route("/auth/oauth/providers", get(controller::oauth_providers))
        .route("/auth/oauth/exchange", post(controller::oauth_exchange))
        .route("/auth/oauth/{provider}/start", get(controller::oauth_start))
        .route(
            "/auth/oauth/{provider}/nonce",
            post(controller::oauth_nonce),
        )
        .route(
            "/auth/oauth/{provider}/token",
            post(controller::oauth_token),
        )
        .route(
            "/auth/oauth/{provider}/callback",
            get(controller::oauth_callback),
        )
        .route(
            "/auth/email/change/send",
            post(controller::send_email_change),
        )
        .route("/auth/email/change", post(controller::change_email))
        .route("/auth/email/verify", post(controller::verify_email))
        .route(
            "/auth/email/verify/send",
            post(controller::send_verification),
        )
        .route(
            "/auth/sessions",
            get(controller::list_sessions).delete(controller::revoke_other_sessions),
        )
        .route("/auth/sessions/{id}", delete(controller::revoke_session))
}
