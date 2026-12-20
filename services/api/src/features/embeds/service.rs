use std::sync::Arc;

use super::link;
use super::models::EmbedPreview;
use super::source::PreviewSource;
use crate::common::error::ApiError;

pub struct EmbedService {
    source: Arc<dyn PreviewSource>,
}

impl EmbedService {
    pub fn new(source: Arc<dyn PreviewSource>) -> Self {
        Self { source }
    }

    pub async fn preview(&self, url: &str) -> Result<EmbedPreview, ApiError> {
        let target = link::parse(url)
            .ok_or_else(|| ApiError::bad_request("unsupported_url", "link cannot be embedded"))?;
        self.source
            .preview(&target)
            .await?
            .ok_or(ApiError::NotFound)
    }
}

#[cfg(test)]
mod tests {
    use async_trait::async_trait;

    use super::*;
    use crate::features::embeds::models::{Provider, Target};

    struct Fake;

    #[async_trait]
    impl PreviewSource for Fake {
        async fn preview(&self, target: &Target) -> anyhow::Result<Option<EmbedPreview>> {
            Ok((!target.short).then(|| EmbedPreview::bare(target)))
        }
    }

    #[tokio::test]
    async fn previews_supported_links_only() {
        let service = EmbedService::new(Arc::new(Fake));
        let got = service
            .preview("https://youtu.be/aqz-KE-bpKQ")
            .await
            .unwrap();
        assert_eq!(got.provider, Provider::Youtube);
        assert!(matches!(
            service.preview("https://example.com/").await,
            Err(ApiError::BadRequest { .. })
        ));
        assert!(matches!(
            service.preview("https://b23.tv/abcd12").await,
            Err(ApiError::NotFound)
        ));
    }
}
