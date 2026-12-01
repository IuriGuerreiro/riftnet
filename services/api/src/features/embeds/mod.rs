mod cache;
mod controller;
mod link;
pub mod models;
mod service;
mod source;

use axum::Router;
use axum::routing::get;

pub use cache::CachedPreviewSource;
pub use service::EmbedService;
pub use source::{HttpPreviewSource, PreviewSource};

use crate::app::AppState;

pub fn routes() -> Router<AppState> {
    Router::new().route("/embeds/preview", get(controller::preview))
}
