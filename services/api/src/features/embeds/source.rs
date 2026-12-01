use std::time::Duration;

use async_trait::async_trait;
use reqwest::{StatusCode, Url, redirect};
use serde::Deserialize;

use super::link;
use super::models::{EmbedPreview, Provider, Target};

#[async_trait]
pub trait PreviewSource: Send + Sync {
    async fn preview(&self, target: &Target) -> anyhow::Result<Option<EmbedPreview>>;
}

const USER_AGENT: &str = "Mozilla/5.0 (compatible; RiftnetEmbed/1.0)";
const MAX_BODY_BYTES: usize = 512 * 1024;
const MAX_HOPS: usize = 3;
const MAX_FIELD_CHARS: usize = 300;

const API_HOSTS: &[&str] = &[
    "www.youtube.com",
    "www.tiktok.com",
    "publish.twitter.com",
    "publish.x.com",
    "api.streamable.com",
    "api.bilibili.com",
];

pub struct HttpPreviewSource {
    api: reqwest::Client,
    resolver: reqwest::Client,
}

impl HttpPreviewSource {
    pub fn new() -> anyhow::Result<Self> {
        let api = reqwest::Client::builder()
            .user_agent(USER_AGENT)
            .timeout(Duration::from_secs(5))
            .redirect(redirect::Policy::custom(|attempt| {
                let allowed = attempt.url().scheme() == "https"
                    && attempt
                        .url()
                        .host_str()
                        .is_some_and(|h| API_HOSTS.contains(&h));
                if attempt.previous().len() >= MAX_HOPS || !allowed {
                    attempt.stop()
                } else {
                    attempt.follow()
                }
            }))
            .build()?;
        let resolver = reqwest::Client::builder()
            .user_agent(USER_AGENT)
            .timeout(Duration::from_secs(5))
            .redirect(redirect::Policy::none())
            .build()?;
        Ok(Self { api, resolver })
    }

    async fn resolve(&self, target: &Target) -> anyhow::Result<Option<Target>> {
        let mut current = target.clone();
        for _ in 0..MAX_HOPS {
            if !current.short {
                return Ok(Some(current));
            }
            let res = self.resolver.get(&current.url).send().await?;
            if !res.status().is_redirection() {
                return Ok(None);
            }
            let Some(location) = res
                .headers()
                .get(reqwest::header::LOCATION)
                .and_then(|v| v.to_str().ok())
            else {
                return Ok(None);
            };
            let next = Url::parse(&current.url)?.join(location)?;
            match link::parse(next.as_str()) {
                Some(t) if t.provider == target.provider => current = t,
                _ => return Ok(None),
            }
        }
        Ok((!current.short).then_some(current))
    }

    async fn get_json<T: for<'de> Deserialize<'de>>(&self, url: Url) -> anyhow::Result<Option<T>> {
        let mut res = self
            .api
            .get(url)
            .header(reqwest::header::ACCEPT, "application/json")
            .send()
            .await?;
        if matches!(
            res.status(),
            StatusCode::NOT_FOUND | StatusCode::BAD_REQUEST | StatusCode::FORBIDDEN
        ) {
            return Ok(None);
        }
        let res_status = res.status();
        anyhow::ensure!(res_status.is_success(), "upstream returned {res_status}");
        let mut body = Vec::new();
        while let Some(chunk) = res.chunk().await? {
            body.extend_from_slice(&chunk);
            anyhow::ensure!(body.len() <= MAX_BODY_BYTES, "upstream body too large");
        }
        Ok(serde_json::from_slice(&body).ok())
    }

    async fn oembed(&self, endpoint: &str, target: &Target) -> anyhow::Result<Option<OEmbed>> {
        let mut url = Url::parse(endpoint)?;
        url.query_pairs_mut().append_pair("url", &target.url);
        self.get_json(url).await
    }

    async fn bilibili(&self, target: &Target) -> anyhow::Result<Option<EmbedPreview>> {
        let id = target.url.rsplit('/').next().unwrap_or_default();
        let mut url = Url::parse("https://api.bilibili.com/x/web-interface/wbi/view")?;
        match id.strip_prefix("av") {
            Some(aid) => url.query_pairs_mut().append_pair("aid", aid),
            None => url.query_pairs_mut().append_pair("bvid", id),
        };
        let Some(view) = self.get_json::<BiliResponse>(url).await? else {
            return Ok(Some(EmbedPreview::bare(target)));
        };
        let Some(data) = view.data.filter(|_| view.code == 0) else {
            return Ok(None);
        };
        Ok(Some(EmbedPreview {
            url: format!("https://www.bilibili.com/video/{}", data.bvid),
            title: clean(data.title),
            author: clean(data.owner.map(|o| o.name)),
            thumbnail_url: https_only(data.pic),
            ..EmbedPreview::bare(target)
        }))
    }
}

#[async_trait]
impl PreviewSource for HttpPreviewSource {
    async fn preview(&self, target: &Target) -> anyhow::Result<Option<EmbedPreview>> {
        let Some(target) = self.resolve(target).await? else {
            return Ok(None);
        };
        let endpoint = match target.provider {
            Provider::Bilibili => return self.bilibili(&target).await,
            Provider::Instagram => return Ok(Some(EmbedPreview::bare(&target))),
            Provider::Youtube => "https://www.youtube.com/oembed?format=json",
            Provider::Tiktok => "https://www.tiktok.com/oembed",
            Provider::X => "https://publish.twitter.com/oembed?omit_script=1&dnt=true",
            Provider::Streamable => "https://api.streamable.com/oembed.json",
        };
        let Some(meta) = self.oembed(endpoint, &target).await? else {
            return Ok(Some(EmbedPreview::bare(&target)));
        };
        let text = match target.provider {
            Provider::X => meta.html.as_deref().and_then(tweet_text),
            _ => None,
        };
        Ok(Some(EmbedPreview {
            title: clean(meta.title),
            author: clean(meta.author_name),
            text: clean(text),
            thumbnail_url: https_only(meta.thumbnail_url),
            ..EmbedPreview::bare(&target)
        }))
    }
}

#[derive(Deserialize)]
struct OEmbed {
    title: Option<String>,
    author_name: Option<String>,
    thumbnail_url: Option<String>,
    html: Option<String>,
}

#[derive(Deserialize)]
struct BiliResponse {
    code: i64,
    data: Option<BiliView>,
}

#[derive(Deserialize)]
struct BiliView {
    bvid: String,
    title: Option<String>,
    pic: Option<String>,
    owner: Option<BiliOwner>,
}

#[derive(Deserialize)]
struct BiliOwner {
    name: String,
}

fn clean(value: Option<String>) -> Option<String> {
    let v = value?;
    let v = v.trim();
    if v.is_empty() {
        return None;
    }
    Some(v.chars().take(MAX_FIELD_CHARS).collect())
}

fn https_only(value: Option<String>) -> Option<String> {
    let v = value?;
    let v = match v.strip_prefix("//") {
        Some(rest) => format!("https://{rest}"),
        None => v.replacen("http://", "https://", 1),
    };
    let url = Url::parse(&v).ok()?;
    (url.scheme() == "https" && url.port().is_none()).then(|| url.into())
}

fn tweet_text(html: &str) -> Option<String> {
    let start = html.find("<p")?;
    let start = start + html[start..].find('>')? + 1;
    let end = start + html[start..].find("</p>")?;
    let mut out = String::new();
    let mut in_tag = false;
    for c in html[start..end].replace("<br>", "\n").chars() {
        match c {
            '<' => in_tag = true,
            '>' => in_tag = false,
            c if !in_tag => out.push(c),
            _ => {}
        }
    }
    Some(
        out.replace("&lt;", "<")
            .replace("&gt;", ">")
            .replace("&quot;", "\"")
            .replace("&#39;", "'")
            .replace("&mdash;", "—")
            .replace("&amp;", "&"),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_tweet_text() {
        let html = "<blockquote class=\"twitter-tweet\"><p lang=\"en\" dir=\"ltr\">just setting up my <a href=\"x\">twttr</a> &amp; more</p>&mdash; jack (@jack)</blockquote>";
        assert_eq!(
            tweet_text(html).as_deref(),
            Some("just setting up my twttr & more")
        );
    }

    #[test]
    fn thumbnails_must_be_https() {
        assert_eq!(
            https_only(Some("//cdn.example.com/a.jpg".into())).as_deref(),
            Some("https://cdn.example.com/a.jpg")
        );
        assert_eq!(
            https_only(Some("http://i0.hdslb.com/a.jpg".into())).as_deref(),
            Some("https://i0.hdslb.com/a.jpg")
        );
        assert_eq!(https_only(Some("javascript:alert(1)".into())), None);
        assert_eq!(https_only(Some("https://x.com:81/a".into())), None);
    }
}
