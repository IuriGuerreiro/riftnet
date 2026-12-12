use std::sync::Arc;
use std::time::Duration;

use async_trait::async_trait;
use redis::AsyncCommands;
use redis::aio::ConnectionManager;

use super::models::{EmbedPreview, Target};
use super::source::PreviewSource;

const FOUND_TTL: Duration = Duration::from_secs(6 * 60 * 60);
const MISSING_TTL: Duration = Duration::from_secs(10 * 60);

pub struct CachedPreviewSource {
    inner: Arc<dyn PreviewSource>,
    redis: ConnectionManager,
}

impl CachedPreviewSource {
    pub fn new(inner: Arc<dyn PreviewSource>, redis: ConnectionManager) -> Self {
        Self { inner, redis }
    }

    fn key(target: &Target) -> String {
        format!("embed:v1:{}", blake3::hash(target.url.as_bytes()).to_hex())
    }
}

#[async_trait]
impl PreviewSource for CachedPreviewSource {
    async fn preview(&self, target: &Target) -> anyhow::Result<Option<EmbedPreview>> {
        let key = Self::key(target);
        let mut conn = self.redis.clone();
        match conn.get::<_, Option<String>>(&key).await {
            Ok(Some(hit)) => {
                if let Ok(cached) = serde_json::from_str::<Option<EmbedPreview>>(&hit) {
                    return Ok(cached);
                }
            }
            Ok(None) => {}
            Err(error) => tracing::warn!(%error, "embed cache read failed"),
        }

        let fresh = self.inner.preview(target).await?;
        let ttl = if fresh.is_some() {
            FOUND_TTL
        } else {
            MISSING_TTL
        };
        let body = serde_json::to_string(&fresh)?;
        if let Err(error) = conn.set_ex::<_, _, ()>(&key, body, ttl.as_secs()).await {
            tracing::warn!(%error, "embed cache write failed");
        }
        Ok(fresh)
    }
}
