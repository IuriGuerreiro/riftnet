pub mod channel_grants;
pub mod channel_service;
mod controller;
pub mod dto;
mod edit;
mod images;
mod layout;
pub mod models;
pub mod permissions;
pub mod repository;
mod role_controller;
pub mod role_service;
pub mod service;
mod unread;

use crate::app::AppState;
use axum::{
    Router,
    routing::{delete, get, patch, post, put},
};

pub fn routes() -> Router<AppState> {
    Router::new()
        .merge(images::routes())
        .merge(layout::routes())
        .merge(unread::routes())
        .route("/servers", get(controller::list).post(controller::create))
        .route(
            "/servers/{server_id}/channels",
            get(controller::list_channels).post(controller::create_channel),
        )
        .route(
            "/servers/{server_id}/invite",
            post(controller::invite).delete(controller::revoke_invite),
        )
        .route(
            "/servers/{server_id}/channels/{channel_id}",
            patch(controller::update_channel).delete(controller::delete_channel),
        )
        .route(
            "/servers/{server_id}/members",
            get(controller::list_members),
        )
        .route("/servers/{server_id}", patch(controller::rename))
        .route(
            "/servers/{server_id}/members/me/nickname",
            put(controller::set_nickname),
        )
        .route(
            "/servers/{server_id}/members/{user_id}",
            delete(controller::kick_member),
        )
        .route(
            "/servers/{server_id}/members/{user_id}/roles/{role_id}",
            put(role_controller::assign).delete(role_controller::unassign),
        )
        .route(
            "/servers/{server_id}/roles",
            get(role_controller::list).post(role_controller::create),
        )
        .route(
            "/servers/{server_id}/roles/order",
            put(role_controller::order),
        )
        .route(
            "/servers/{server_id}/roles/{role_id}",
            patch(role_controller::update).delete(role_controller::delete),
        )
        .route(
            "/servers/{server_id}/bans/{user_id}",
            post(controller::ban_member).delete(controller::unban_member),
        )
        .route("/servers/{server_id}/bans", get(controller::list_bans))
        .route("/servers/{server_id}/leave", post(controller::leave))
        .route("/servers/join", post(controller::join))
}
