use reqwest::Url;

use super::models::{Provider, Target};

const MAX_URL_LEN: usize = 2048;

fn is_token(s: &str, min: usize, max: usize) -> bool {
    (min..=max).contains(&s.len())
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

fn is_digits(s: &str, min: usize, max: usize) -> bool {
    (min..=max).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_digit())
}

fn target(provider: Provider, url: String) -> Option<Target> {
    Some(Target {
        provider,
        url,
        short: false,
    })
}

fn short(provider: Provider, url: String) -> Option<Target> {
    Some(Target {
        provider,
        url,
        short: true,
    })
}

pub fn parse(href: &str) -> Option<Target> {
    if href.len() > MAX_URL_LEN {
        return None;
    }
    let url = Url::parse(href).ok()?;
    if !matches!(url.scheme(), "https" | "http") || url.port().is_some() {
        return None;
    }
    let host = url.host_str()?.to_ascii_lowercase();
    let host = host.strip_prefix("www.").unwrap_or(&host);
    let seg: Vec<&str> = url
        .path_segments()
        .map(|s| s.filter(|p| !p.is_empty()).collect())
        .unwrap_or_default();

    match (host, seg.as_slice()) {
        ("youtube.com" | "m.youtube.com" | "music.youtube.com", ["watch"]) => {
            let id = url.query_pairs().find(|(k, _)| k == "v")?.1;
            is_token(&id, 11, 11).then_some(())?;
            target(
                Provider::Youtube,
                format!("https://www.youtube.com/watch?v={id}"),
            )
        }
        ("youtube.com" | "m.youtube.com", ["shorts" | "embed" | "live", id])
        | ("youtu.be", [id])
            if is_token(id, 11, 11) =>
        {
            target(
                Provider::Youtube,
                format!("https://www.youtube.com/watch?v={id}"),
            )
        }

        ("tiktok.com" | "m.tiktok.com", [user, "video" | "photo", id])
            if user.starts_with('@') && is_digits(id, 10, 25) =>
        {
            let user = &user[1..];
            is_token(user, 1, 64)
                .then(|| format!("https://www.tiktok.com/@{user}/video/{id}"))
                .and_then(|u| target(Provider::Tiktok, u))
        }
        ("tiktok.com", ["embed", "v2", id] | ["player", "v1", id]) if is_digits(id, 10, 25) => {
            target(
                Provider::Tiktok,
                format!("https://www.tiktok.com/@_/video/{id}"),
            )
        }
        ("vm.tiktok.com" | "vt.tiktok.com", [code]) if is_token(code, 4, 32) => {
            short(Provider::Tiktok, format!("https://{host}/{code}/"))
        }
        ("tiktok.com", ["t", code]) if is_token(code, 4, 32) => short(
            Provider::Tiktok,
            format!("https://www.tiktok.com/t/{code}/"),
        ),

        ("instagram.com", ["reel" | "reels" | "p" | "tv", code]) if is_token(code, 5, 64) => {
            let kind = if seg[0] == "p" { "p" } else { "reel" };
            target(
                Provider::Instagram,
                format!("https://www.instagram.com/{kind}/{code}/"),
            )
        }

        ("bilibili.com" | "m.bilibili.com", ["video", id]) if is_bilibili_id(id) => target(
            Provider::Bilibili,
            format!("https://www.bilibili.com/video/{id}"),
        ),
        ("b23.tv", [code]) if is_token(code, 4, 16) => {
            short(Provider::Bilibili, format!("https://b23.tv/{code}"))
        }

        ("x.com" | "twitter.com" | "mobile.twitter.com" | "mobile.x.com", [user, "status", id])
            if is_token(user, 1, 32) && is_digits(id, 1, 25) =>
        {
            target(Provider::X, format!("https://x.com/{user}/status/{id}"))
        }

        ("streamable.com", [code] | ["e" | "o", code]) if is_token(code, 3, 16) => target(
            Provider::Streamable,
            format!("https://streamable.com/{code}"),
        ),

        _ => None,
    }
}

pub fn is_bilibili_id(id: &str) -> bool {
    match id.get(..2) {
        Some("BV") => is_token(id, 12, 12),
        Some("av") => is_digits(&id[2..], 1, 12),
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn p(href: &str) -> Option<(Provider, String, bool)> {
        parse(href).map(|t| (t.provider, t.url, t.short))
    }

    #[test]
    fn canonicalises_full_links() {
        assert_eq!(
            p("https://youtube.com/shorts/aqz-KE-bpKQ?feature=share")
                .unwrap()
                .1,
            "https://www.youtube.com/watch?v=aqz-KE-bpKQ"
        );
        assert_eq!(
            p("https://www.tiktok.com/@scout2015/video/6718335390845095173?lang=en").unwrap(),
            (
                Provider::Tiktok,
                "https://www.tiktok.com/@scout2015/video/6718335390845095173".into(),
                false
            )
        );
        assert_eq!(
            p("https://twitter.com/jack/status/20").unwrap().1,
            "https://x.com/jack/status/20"
        );
        assert_eq!(
            p("https://www.instagram.com/reels/C5zU3ZpLp3A/?igsh=x")
                .unwrap()
                .1,
            "https://www.instagram.com/reel/C5zU3ZpLp3A/"
        );
        assert_eq!(
            p("https://m.bilibili.com/video/BV1xx411c7mD?p=2")
                .unwrap()
                .1,
            "https://www.bilibili.com/video/BV1xx411c7mD"
        );
        assert_eq!(
            p("https://streamable.com/e/moo").unwrap().1,
            "https://streamable.com/moo"
        );
    }

    #[test]
    fn marks_short_links() {
        assert!(p("https://vm.tiktok.com/ZMhvqjqjq/").unwrap().2);
        assert!(p("https://www.tiktok.com/t/ZTabc123/").unwrap().2);
        assert_eq!(
            p("https://b23.tv/BV1xx411c7mD").unwrap(),
            (
                Provider::Bilibili,
                "https://b23.tv/BV1xx411c7mD".into(),
                true
            )
        );
    }

    #[test]
    fn rejects_everything_else() {
        for bad in [
            "https://example.com/watch?v=aqz-KE-bpKQ",
            "https://youtube.com:8443/watch?v=aqz-KE-bpKQ",
            "ftp://youtube.com/watch?v=aqz-KE-bpKQ",
            "https://www.tiktok.com/@user/video/abc",
            "https://x.com/jack",
            "https://vimeo.com/76979871",
            "https://bilibili.com/video/BV1",
            "https://127.0.0.1/video/1",
            "not a url",
        ] {
            assert_eq!(parse(bad), None, "{bad}");
        }
    }
}
