mod controller;
pub mod models;
pub mod repository;
pub mod service;

use axum::Router;
use axum::routing::{delete, get, put};

use crate::app::AppState;

pub fn routes() -> Router<AppState> {
    Router::new()
        .route(
            "/bots",
            get(controller::list_bots).post(controller::create_bot),
        )
        .route(
            "/bots/{bot_id}/keys",
            get(controller::list_keys).post(controller::issue_key),
        )
        .route(
            "/bots/{bot_id}/keys/{key_id}",
            delete(controller::revoke_key),
        )
        .route("/bots/{bot_id}/servers", get(controller::list_bot_servers))
        .route(
            "/bots/{bot_id}/servers/{server_id}",
            put(controller::add_to_server).delete(controller::remove_from_server),
        )
        .route("/bot/me", get(controller::bot_me))
        .route("/bot/servers", get(controller::my_servers))
        .route(
            "/bot/servers/{server_id}/channels",
            get(controller::my_channels),
        )
}
