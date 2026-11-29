//! Update channels. A build ships with one feed, stable or nightly; the user may switch.
//! The JS `Update` class wraps the stored resource, so the plugin still downloads and installs.

use serde::Serialize;
use tauri::{Manager, Runtime, Webview};

const STABLE_FEED: &str = "/latest/download/latest.json";
const NIGHTLY_FEED: &str = "/download/update-feed/nightly.json";

#[derive(Serialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Channel {
    Stable,
    Nightly,
}

impl Channel {
    fn parse(name: &str) -> Result<Self, String> {
        match name {
            "stable" => Ok(Self::Stable),
            "nightly" => Ok(Self::Nightly),
            _ => Err(format!("Unknown update channel: {name}")),
        }
    }

    fn feed(self) -> &'static str {
        match self {
            Self::Stable => STABLE_FEED,
            Self::Nightly => NIGHTLY_FEED,
        }
    }
}

/// The build's own feed, split into the releases base URL and its channel.
fn configured_feed(endpoint: &str) -> Option<(&str, Channel)> {
    [Channel::Stable, Channel::Nightly]
        .into_iter()
        .find_map(|channel| Some((endpoint.strip_suffix(channel.feed())?, channel)))
}

fn configured<R: Runtime>(webview: &Webview<R>) -> Result<(String, Channel), String> {
    let config = webview.config();
    let endpoint = config
        .plugins
        .0
        .get("updater")
        .and_then(|updater| updater.get("endpoints")?.get(0)?.as_str())
        .ok_or("This build has no update feed.")?;
    let (base, channel) =
        configured_feed(endpoint).ok_or("This build's update feed is not a known channel.")?;
    Ok((base.to_owned(), channel))
}

/// Switching channel may move to a lower version, such as nightly 0.0.3-nightly.x to stable 0.0.2.
fn should_install(current_is_nightly: bool, channel: Channel, newer: bool, same: bool) -> bool {
    let switching = current_is_nightly != (channel == Channel::Nightly);
    if switching { !same } else { newer }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateMetadata {
    rid: tauri::ResourceId,
    current_version: String,
    version: String,
    body: Option<String>,
    raw_json: serde_json::Value,
}

/// The channel this build was released on.
#[tauri::command]
pub fn update_channel<R: Runtime>(webview: Webview<R>) -> Result<Channel, String> {
    configured(&webview).map(|(_, channel)| channel)
}

#[cfg(any(windows, target_os = "linux"))]
#[tauri::command]
pub async fn check_update<R: Runtime>(
    webview: Webview<R>,
    channel: String,
    timeout_ms: u64,
) -> Result<Option<UpdateMetadata>, String> {
    use std::time::Duration;
    use tauri_plugin_updater::UpdaterExt;

    let channel = Channel::parse(&channel)?;
    let (base, _) = configured(&webview)?;
    let url = tauri::Url::parse(&format!("{base}{}", channel.feed())).map_err(|e| e.to_string())?;
    let update = webview
        .updater_builder()
        .endpoints(vec![url])
        .map_err(|e| e.to_string())?
        .timeout(Duration::from_millis(timeout_ms))
        .version_comparator(move |current, release| {
            let current_is_nightly = current.pre.as_str().starts_with("nightly");
            should_install(
                current_is_nightly,
                channel,
                release.version > current,
                release.version == current,
            )
        })
        .build()
        .map_err(|e| e.to_string())?
        .check()
        .await
        .map_err(|e| e.to_string())?;

    Ok(update.map(|update| UpdateMetadata {
        current_version: update.current_version.clone(),
        version: update.version.clone(),
        body: update.body.clone(),
        raw_json: update.raw_json.clone(),
        rid: webview.resources_table().add(update),
    }))
}

#[cfg(not(any(windows, target_os = "linux")))]
#[tauri::command]
pub async fn check_update<R: Runtime>(
    _webview: Webview<R>,
    _channel: String,
    _timeout_ms: u64,
) -> Result<Option<UpdateMetadata>, String> {
    Err("Updates are not supported on this platform.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_feed_channel() {
        let base = "https://github.com/o/r/releases";
        assert_eq!(
            configured_feed(&format!("{base}{STABLE_FEED}")),
            Some((base, Channel::Stable))
        );
        assert_eq!(
            configured_feed(&format!("{base}{NIGHTLY_FEED}")),
            Some((base, Channel::Nightly))
        );
        assert_eq!(configured_feed("https://example.com/feed.json"), None);
    }

    #[test]
    fn installs_newer_on_the_same_channel_and_any_other_version_when_switching() {
        // Same channel: only newer.
        assert!(should_install(false, Channel::Stable, true, false));
        assert!(!should_install(false, Channel::Stable, false, false));
        assert!(!should_install(true, Channel::Nightly, false, false));
        // Switching: older is fine, the same version is not.
        assert!(should_install(true, Channel::Stable, false, false));
        assert!(should_install(false, Channel::Nightly, true, false));
        assert!(!should_install(true, Channel::Stable, false, true));
    }
}
