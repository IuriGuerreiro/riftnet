use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Provider {
    Youtube,
    Tiktok,
    Instagram,
    Bilibili,
    X,
    Streamable,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Target {
    pub provider: Provider,
    pub url: String,
    pub short: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EmbedPreview {
    pub provider: Provider,
    pub url: String,
    pub title: Option<String>,
    pub author: Option<String>,
    pub text: Option<String>,
    pub thumbnail_url: Option<String>,
}

impl EmbedPreview {
    pub fn bare(target: &Target) -> Self {
        Self {
            provider: target.provider,
            url: target.url.clone(),
            title: None,
            author: None,
            text: None,
            thumbnail_url: None,
        }
    }
}
