use std::sync::Arc;

use bytes::Bytes;
use protocol::v1::{UserUpdated, envelope::Payload};
use unicode_segmentation::UnicodeSegmentation;

use super::image::ProfileImage;
use super::image_store::{ImageOwner, ImageStore};
use super::models::User;
use super::repository::{ProfileUpdate, UserRepo};
use crate::common::error::{ApiError, RepoError};
use crate::common::events::EventBus;
use crate::features::conversations::repository::ConversationRepo;
use crate::features::friends::audience::audience;
use crate::features::friends::repository::FriendRepo;
use crate::features::safety::repository::BlockRepo;
use crate::notify;

pub const MAX_DISPLAY_NAME_CHARS: usize = 32;
pub const MAX_BIO_CHARS: usize = 190;
pub const MAX_CUSTOM_STATUS_CHARS: usize = 128;
pub const MAX_PRONOUNS_CHARS: usize = 40;
pub const MAX_LINKS: usize = 5;
pub const MAX_LINK_CHARS: usize = 200;
const MAX_EMOJI_CHARS: usize = 16;

#[derive(Debug, Default, serde::Deserialize)]
pub struct ProfileChanges {
    pub display_name: Option<String>,
    pub bio: Option<String>,
    pub custom_status: Option<String>,
    pub pronouns: Option<String>,
    pub accent_color: Option<String>,
    pub name_color: Option<String>,
    pub status_emoji: Option<String>,
    pub links: Option<Vec<String>>,
}

pub struct UserService {
    repo: Arc<dyn UserRepo>,
    images: Arc<ImageStore>,
    friends: Arc<dyn FriendRepo>,
    conversations: Arc<dyn ConversationRepo>,
    blocks: Arc<dyn BlockRepo>,
    events: Arc<dyn EventBus>,
}

impl UserService {
    pub fn new(
        repo: Arc<dyn UserRepo>,
        images: Arc<ImageStore>,
        friends: Arc<dyn FriendRepo>,
        conversations: Arc<dyn ConversationRepo>,
        blocks: Arc<dyn BlockRepo>,
        events: Arc<dyn EventBus>,
    ) -> Self {
        Self {
            repo,
            images,
            friends,
            conversations,
            blocks,
            events,
        }
    }

    #[tracing::instrument(name = "users.get", skip_all, fields(user.id = id))]
    pub async fn get(&self, id: i64) -> Result<User, ApiError> {
        self.repo.find_by_id(id).await?.ok_or(ApiError::NotFound)
    }

    #[tracing::instrument(name = "users.set_username", skip_all, fields(user.id = id))]
    pub async fn set_username(&self, id: i64, raw: &str) -> Result<User, ApiError> {
        let username = normalize_username(raw)?;
        let user = match self.repo.set_username(id, &username).await {
            Ok(Some(user)) => user,
            Ok(None) => return Err(ApiError::NotFound),
            Err(RepoError::Conflict) => {
                return Err(ApiError::conflict(
                    "username_taken",
                    "that username is taken",
                ));
            }
            Err(e) => return Err(e.into()),
        };
        self.announce(&user).await;
        Ok(user)
    }

    #[tracing::instrument(name = "users.update_profile", skip_all, fields(user.id = me))]
    pub async fn update_profile(&self, me: i64, changes: ProfileChanges) -> Result<User, ApiError> {
        let links = changes.links.as_deref().map(parse_links).transpose()?;
        let update = ProfileUpdate {
            display_name: clean_text(
                changes.display_name.as_deref(),
                MAX_DISPLAY_NAME_CHARS,
                false,
                "invalid_display_name",
            )?,
            bio: clean_text(changes.bio.as_deref(), MAX_BIO_CHARS, true, "invalid_bio")?,
            custom_status: clean_text(
                changes.custom_status.as_deref(),
                MAX_CUSTOM_STATUS_CHARS,
                false,
                "invalid_custom_status",
            )?,
            pronouns: clean_text(
                changes.pronouns.as_deref(),
                MAX_PRONOUNS_CHARS,
                false,
                "invalid_pronouns",
            )?,
            accent_color: changes
                .accent_color
                .as_deref()
                .map(|raw| parse_color(raw, "invalid_accent_color"))
                .transpose()?,
            name_color: changes
                .name_color
                .as_deref()
                .map(|raw| parse_color(raw, "invalid_name_color"))
                .transpose()?,
            status_emoji: changes
                .status_emoji
                .as_deref()
                .map(parse_status_emoji)
                .transpose()?,
            links: links.as_deref(),
        };
        let user = self
            .repo
            .set_profile(me, update)
            .await?
            .ok_or(ApiError::NotFound)?;
        self.announce(&user).await;
        Ok(user)
    }

    #[tracing::instrument(name = "users.set_image", skip_all, fields(user.id = me, kind = kind.name(), bytes = data.len()))]
    pub async fn set_image(
        &self,
        me: i64,
        kind: ProfileImage,
        data: Bytes,
    ) -> Result<User, ApiError> {
        let hash = self.images.upload(ImageOwner::User(me), kind, data).await?;
        let (user, old) = match self.repo.set_image(me, kind, Some(&hash)).await {
            Ok(Some(swap)) => swap,
            Ok(None) => {
                self.images
                    .delete_files(ImageOwner::User(me), kind, &hash)
                    .await;
                return Err(ApiError::NotFound);
            }
            Err(err) => {
                self.images
                    .delete_files(ImageOwner::User(me), kind, &hash)
                    .await;
                return Err(err.into());
            }
        };
        self.announce(&user).await;
        if let Some(old) = old {
            self.images
                .delete_files(ImageOwner::User(me), kind, &old)
                .await;
        }
        Ok(user)
    }

    #[tracing::instrument(name = "users.remove_image", skip_all, fields(user.id = me, kind = kind.name()))]
    pub async fn remove_image(&self, me: i64, kind: ProfileImage) -> Result<User, ApiError> {
        let (user, old) = self
            .repo
            .set_image(me, kind, None)
            .await?
            .ok_or(ApiError::NotFound)?;
        if let Some(old) = old {
            self.announce(&user).await;
            self.images
                .delete_files(ImageOwner::User(me), kind, &old)
                .await;
        }
        Ok(user)
    }

    #[tracing::instrument(name = "users.image_url", skip_all, fields(user.id = user_id, kind = kind.name()))]
    pub async fn image_url(
        &self,
        user_id: i64,
        kind: ProfileImage,
        hash_hex: &str,
        width: Option<u32>,
    ) -> Result<String, ApiError> {
        let mut widths = kind.widths();
        let default = widths.next().expect("at least one size");
        let width = width.unwrap_or(default);
        if width != default && !widths.any(|w| w == width) {
            let allowed: Vec<String> = kind.widths().map(|w| w.to_string()).collect();
            return Err(ApiError::bad_request(
                "bad_size",
                format!("size must be one of {}", allowed.join(", ")),
            ));
        }
        let user = self.get(user_id).await?;
        let current = match kind {
            ProfileImage::Avatar => user.avatar_hex(),
            ProfileImage::Banner => user.banner_hex(),
        };
        if current.as_deref() != Some(hash_hex) {
            return Err(ApiError::NotFound);
        }
        self.images
            .url(ImageOwner::User(user_id), kind, hash_hex, width)
            .await
    }

    async fn announce(&self, user: &User) {
        let mut receivers: Vec<i64> =
            match audience(&*self.friends, &*self.conversations, &*self.blocks, user.id).await {
                Ok(set) => set.into_iter().collect(),
                Err(err) => {
                    tracing::warn!(error = ?err, "profile push skipped: audience lookup failed");
                    return;
                }
            };
        receivers.push(user.id);
        let payload = Payload::UserUpdated(UserUpdated {
            user: Some(user.into()),
        });
        notify!(self.events, &receivers, payload, "profile push failed");
    }

    #[tracing::instrument(name = "users.search", skip_all, fields(user.id = me))]
    pub async fn search(
        &self,
        me: i64,
        raw_query: &str,
        limit: Option<u32>,
    ) -> Result<Vec<User>, ApiError> {
        let prefix = normalize_search_query(raw_query)?;
        Ok(self
            .repo
            .search_by_username_prefix(
                &prefix,
                &prefix_upper_bound(&prefix),
                me,
                search_limit(limit),
            )
            .await?)
    }
}

pub const SEARCH_DEFAULT_LIMIT: u32 = 20;
pub const SEARCH_MAX_LIMIT: u32 = 50;

fn search_limit(requested: Option<u32>) -> i64 {
    requested
        .unwrap_or(SEARCH_DEFAULT_LIMIT)
        .clamp(1, SEARCH_MAX_LIMIT)
        .into()
}

fn valid_username(name: &str, min_len: usize) -> bool {
    (min_len..=32).contains(&name.len())
        && name
            .bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || matches!(c, b'_' | b'.'))
}

fn normalize_search_query(raw: &str) -> Result<String, ApiError> {
    let query = raw.trim().to_lowercase();
    if !valid_username(&query, 1) {
        return Err(ApiError::bad_request(
            "invalid_query",
            "1–32 characters: letters, numbers, _ and .",
        ));
    }
    Ok(query)
}

fn prefix_upper_bound(prefix: &str) -> String {
    let mut bytes = prefix.as_bytes().to_vec();
    if let Some(last) = bytes.last_mut() {
        *last += 1;
    }
    String::from_utf8(bytes).expect("ascii stays ascii")
}

fn parse_color(raw: &str, code: &'static str) -> Result<Option<i32>, ApiError> {
    let text = raw.trim();
    if text.is_empty() {
        return Ok(None);
    }
    let bad = || ApiError::bad_request(code, "use a #rrggbb color");
    let digits = text.strip_prefix('#').ok_or_else(bad)?;
    if digits.len() != 6 || !digits.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(bad());
    }
    i32::from_str_radix(digits, 16).map(Some).map_err(|_| bad())
}

fn parse_status_emoji(raw: &str) -> Result<Option<&str>, ApiError> {
    let text = raw.trim();
    if text.is_empty() {
        return Ok(None);
    }
    let one_grapheme = text.graphemes(true).count() == 1;
    let short = text.chars().count() <= MAX_EMOJI_CHARS;
    if !one_grapheme || !short || !text.chars().any(is_emoji_char) {
        return Err(ApiError::bad_request(
            "invalid_status_emoji",
            "use a single emoji",
        ));
    }
    Ok(Some(text))
}

fn is_emoji_char(c: char) -> bool {
    matches!(
        c as u32,
        0xFE0F | 0x20E3 | 0x2300..=0x23FF | 0x2600..=0x27BF | 0x2B00..=0x2BFF | 0x1F000..=0x1FAFF
    )
}

fn parse_links(raw: &[String]) -> Result<Vec<String>, ApiError> {
    if raw.len() > MAX_LINKS {
        return Err(ApiError::bad_request(
            "invalid_links",
            format!("at most {MAX_LINKS} links"),
        ));
    }
    let mut links: Vec<String> = Vec::with_capacity(raw.len());
    for item in raw {
        let text = item.trim();
        let bad = || {
            ApiError::bad_request(
                "invalid_links",
                format!("each link must be an https:// URL up to {MAX_LINK_CHARS} characters"),
            )
        };
        if text.is_empty() || text.chars().count() > MAX_LINK_CHARS {
            return Err(bad());
        }
        let url = url::Url::parse(text).map_err(|_| bad())?;
        let plain = url.username().is_empty() && url.password().is_none();
        if url.scheme() != "https" || url.host_str().is_none() || !plain {
            return Err(bad());
        }
        let link = url.to_string();
        if link.chars().count() > MAX_LINK_CHARS {
            return Err(bad());
        }
        if !links.contains(&link) {
            links.push(link);
        }
    }
    Ok(links)
}

pub(crate) fn clean_text<'a>(
    raw: Option<&'a str>,
    max: usize,
    multiline: bool,
    code: &'static str,
) -> Result<Option<Option<&'a str>>, ApiError> {
    let Some(raw) = raw else { return Ok(None) };
    let text = raw.trim();
    if text.chars().count() > max {
        return Err(ApiError::bad_request(
            code,
            format!("at most {max} characters"),
        ));
    }
    if text
        .chars()
        .any(|c| c.is_control() && !(multiline && c == '\n'))
    {
        return Err(ApiError::bad_request(code, "no control characters"));
    }
    Ok(Some((!text.is_empty()).then_some(text)))
}

pub async fn find_user(users: &dyn UserRepo, username: &str) -> Result<User, ApiError> {
    let not_found = || ApiError::bad_request("user_not_found", "no user with that username");
    let username = normalize_username(username).map_err(|_| not_found())?;
    users
        .find_by_username(&username)
        .await?
        .ok_or_else(not_found)
}

fn normalize_username(raw: &str) -> Result<String, ApiError> {
    let username = raw.trim().to_lowercase();
    if !valid_username(&username, 3) {
        return Err(ApiError::bad_request(
            "invalid_username",
            "3–32 characters: letters, numbers, _ and .",
        ));
    }
    Ok(username)
}

#[cfg(test)]
mod tests {
    use super::super::image;
    use crate::common::storage::FileStore;
    use protocol::Message as _;
    use protocol::v1::Envelope;
    use std::collections::HashMap;
    use std::sync::Mutex;
    use std::time::Duration;

    use async_trait::async_trait;
    use futures::stream::BoxStream;

    use super::*;
    use crate::features::conversations::tests::FakeConversations;
    use crate::features::friends::models::FriendshipStatus;
    use crate::features::friends::repository::tests::FakeFriendRepo;
    use crate::features::users::repository::tests::FakeUsers;

    const ANA: i64 = 10;
    const BOB: i64 = 20;
    const CAT: i64 = 30;
    const DAN: i64 = 40;

    #[derive(Default)]
    struct FakeStore(Mutex<HashMap<String, Bytes>>);

    impl FakeStore {
        fn keys(&self) -> Vec<String> {
            let mut keys: Vec<String> = self.0.lock().unwrap().keys().cloned().collect();
            keys.sort();
            keys
        }
    }

    #[async_trait]
    impl FileStore for FakeStore {
        async fn put_object(&self, key: &str, _: &str, data: Bytes) -> anyhow::Result<()> {
            self.0.lock().unwrap().insert(key.into(), data);
            Ok(())
        }
        async fn view_url(&self, key: &str, _: Duration) -> anyhow::Result<String> {
            Ok(format!("https://files.test/{key}"))
        }
        async fn delete(&self, key: &str) -> anyhow::Result<()> {
            self.0.lock().unwrap().remove(key);
            Ok(())
        }
        async fn start_upload(&self, _: &str, _: &str) -> anyhow::Result<String> {
            unimplemented!()
        }
        async fn put_part(&self, _: &str, _: &str, _: u32, _: Bytes) -> anyhow::Result<String> {
            unimplemented!()
        }
        async fn finish_upload(&self, _: &str, _: &str, _: &[String]) -> anyhow::Result<()> {
            unimplemented!()
        }
        async fn list_parts(&self, _: &str, _: &str) -> anyhow::Result<Vec<(u32, String, i64)>> {
            unimplemented!()
        }
        async fn abort_upload(&self, _: &str, _: &str) -> anyhow::Result<()> {
            unimplemented!()
        }
        async fn object_size(&self, _: &str) -> anyhow::Result<Option<i64>> {
            unimplemented!()
        }
        async fn download_url(&self, _: &str, _: &str, _: Duration) -> anyhow::Result<String> {
            unimplemented!()
        }
        async fn preview_url(&self, _: &str, _: &str, _: Duration) -> anyhow::Result<String> {
            unimplemented!()
        }
    }

    #[derive(Default)]
    struct FakeEvents(Mutex<Vec<(Vec<i64>, protocol::v1::User)>>);

    #[async_trait]
    impl EventBus for FakeEvents {
        async fn publish_to_users(&self, ids: &[i64], payload: Bytes) -> anyhow::Result<()> {
            if let Some(Payload::UserUpdated(u)) = Envelope::decode(payload)?.payload {
                let mut to = ids.to_vec();
                to.sort_unstable();
                self.0.lock().unwrap().push((to, u.user.unwrap()));
            }
            Ok(())
        }
        async fn subscribe_user(&self, _: i64) -> anyhow::Result<BoxStream<'static, Bytes>> {
            unimplemented!()
        }
    }

    struct Setup {
        svc: UserService,
        store: Arc<FakeStore>,
        events: Arc<FakeEvents>,
    }

    impl Setup {
        fn pushes(&self) -> Vec<(Vec<i64>, protocol::v1::User)> {
            std::mem::take(&mut *self.events.0.lock().unwrap())
        }
    }

    fn setup() -> Setup {
        let users = FakeUsers::new(&[(ANA, "u10"), (BOB, "u20"), (CAT, "u30"), (DAN, "u40")]);
        let store = Arc::new(FakeStore::default());
        let events = Arc::new(FakeEvents::default());
        let svc = UserService::new(
            Arc::new(users),
            Arc::new(ImageStore::new(store.clone())),
            Arc::new(
                FakeFriendRepo::default()
                    .with(ANA, BOB, FriendshipStatus::Accepted)
                    .with(DAN, ANA, FriendshipStatus::Pending),
            ),
            Arc::new(FakeConversations::dm(1, vec![ANA, CAT])),
            Arc::new(crate::features::safety::repository::MemoryBlockRepo::default()),
            events.clone(),
        );
        Setup { svc, store, events }
    }

    impl UserService {
        async fn set_avatar_t(&self, me: i64, data: Bytes) -> Result<User, ApiError> {
            self.set_image(me, ProfileImage::Avatar, data).await
        }
    }

    #[tokio::test]
    async fn partial_updates_keep_the_other_field() {
        let t = setup();
        let changes = |name: Option<&str>, bio: Option<&str>| ProfileChanges {
            display_name: name.map(String::from),
            bio: bio.map(String::from),
            custom_status: None,
            ..Default::default()
        };
        t.svc
            .update_profile(ANA, changes(Some("Ana"), None))
            .await
            .unwrap();
        let u = t
            .svc
            .update_profile(ANA, changes(None, Some("bio")))
            .await
            .unwrap();
        assert_eq!(u.display_name.as_deref(), Some("Ana"));
        assert_eq!(u.bio.as_deref(), Some("bio"));
    }

    fn png(w: u32, h: u32) -> Bytes {
        image::tests::png(w, h).into()
    }

    #[tokio::test]
    async fn profile_update_merges_validates_and_pushes() {
        let t = setup();
        let u = t
            .svc
            .update_profile(
                ANA,
                ProfileChanges {
                    display_name: Some("  Ana B  ".into()),
                    bio: Some("hi\nthere".into()),
                    custom_status: None,
                    ..Default::default()
                },
            )
            .await
            .unwrap();
        assert_eq!(u.display_name.as_deref(), Some("Ana B"));
        assert_eq!(u.bio.as_deref(), Some("hi\nthere"));

        let pushes = t.pushes();
        assert_eq!(pushes.len(), 1);
        assert_eq!(
            pushes[0].0,
            vec![ANA, BOB, CAT],
            "not DAN: request is pending"
        );
        assert_eq!(pushes[0].1.display_name, "Ana B");

        let u = t
            .svc
            .update_profile(
                ANA,
                ProfileChanges {
                    display_name: None,
                    bio: Some("".into()),
                    custom_status: None,
                    ..Default::default()
                },
            )
            .await
            .unwrap();
        assert_eq!(u.display_name.as_deref(), Some("Ana B"));
        assert_eq!(u.bio, None);
    }

    #[tokio::test]
    async fn profile_rejects_bad_text() {
        let t = setup();
        for changes in [
            ProfileChanges {
                display_name: Some("a".repeat(33)),
                bio: None,
                custom_status: None,
                ..Default::default()
            },
            ProfileChanges {
                display_name: Some("two\nlines".into()),
                bio: None,
                custom_status: None,
                ..Default::default()
            },
            ProfileChanges {
                display_name: None,
                bio: Some("b".repeat(191)),
                custom_status: None,
                ..Default::default()
            },
            ProfileChanges {
                display_name: None,
                bio: Some("bell\u{7}".into()),
                custom_status: None,
                ..Default::default()
            },
        ] {
            assert!(t.svc.update_profile(ANA, changes).await.is_err());
        }
        assert!(t.pushes().is_empty());
    }

    #[tokio::test]
    async fn username_change_pushes() {
        let t = setup();
        t.svc.set_username(ANA, "Ana").await.unwrap();
        assert_eq!(t.pushes()[0].1.username, "ana");
    }

    #[tokio::test]
    async fn avatar_upload_replace_and_remove() {
        let t = setup();
        let first = t.svc.set_avatar_t(ANA, png(40, 30)).await.unwrap();
        let h1 = first.avatar_hex().unwrap();
        assert_eq!(
            t.store.keys(),
            vec![
                ProfileImage::Avatar.key(ANA, &h1, 128),
                ProfileImage::Avatar.key(ANA, &h1, 512)
            ]
        );
        let pushes = t.pushes();
        assert_eq!(pushes[0].0, vec![ANA, BOB, CAT]);
        assert_eq!(pushes[0].1.avatar_hash, h1);

        let again = t.svc.set_avatar_t(ANA, png(40, 30)).await.unwrap();
        let h1b = again.avatar_hex().unwrap();
        assert_ne!(h1, h1b, "every upload gets its own id");
        assert_eq!(
            t.store.keys(),
            vec![
                ProfileImage::Avatar.key(ANA, &h1b, 128),
                ProfileImage::Avatar.key(ANA, &h1b, 512)
            ]
        );

        let second = t.svc.set_avatar_t(ANA, png(50, 50)).await.unwrap();
        let h2 = second.avatar_hex().unwrap();
        assert_ne!(h1, h2);
        assert_eq!(
            t.store.keys(),
            vec![
                ProfileImage::Avatar.key(ANA, &h2, 128),
                ProfileImage::Avatar.key(ANA, &h2, 512)
            ]
        );

        t.pushes();
        let removed = t.svc.remove_image(ANA, ProfileImage::Avatar).await.unwrap();
        assert_eq!(removed.avatar_hash, None);
        assert!(t.store.keys().is_empty());
        assert_eq!(t.pushes()[0].1.avatar_hash, "");

        t.svc.remove_image(ANA, ProfileImage::Avatar).await.unwrap();
        assert!(t.pushes().is_empty());
    }

    #[tokio::test]
    async fn bad_avatar_stores_nothing() {
        let t = setup();
        assert!(
            t.svc
                .set_avatar_t(ANA, Bytes::from_static(b"not an image"))
                .await
                .is_err()
        );
        assert!(t.store.keys().is_empty());
        assert!(t.pushes().is_empty());
    }

    #[tokio::test]
    async fn avatar_url_only_for_current_hash_and_known_sizes() {
        let t = setup();
        let h = t
            .svc
            .set_avatar_t(ANA, png(20, 20))
            .await
            .unwrap()
            .avatar_hex()
            .unwrap();

        let url = t
            .svc
            .image_url(ANA, ProfileImage::Avatar, &h, None)
            .await
            .unwrap();
        assert!(url.ends_with(&format!("{h}/128.webp")));
        assert!(
            t.svc
                .image_url(ANA, ProfileImage::Avatar, &h, Some(512))
                .await
                .is_ok()
        );
        assert!(
            t.svc
                .image_url(ANA, ProfileImage::Avatar, &h, Some(64))
                .await
                .is_err()
        );
        assert!(matches!(
            t.svc
                .image_url(ANA, ProfileImage::Avatar, &"0".repeat(64), None)
                .await,
            Err(ApiError::NotFound)
        ));
        assert!(matches!(
            t.svc.image_url(BOB, ProfileImage::Avatar, &h, None).await,
            Err(ApiError::NotFound)
        ));
    }

    #[tokio::test]
    async fn pronouns_and_accent_color() {
        let t = setup();
        let u = t
            .svc
            .update_profile(
                ANA,
                ProfileChanges {
                    pronouns: Some(" she/her ".into()),
                    accent_color: Some("#1A2b3C".into()),
                    ..Default::default()
                },
            )
            .await
            .unwrap();
        assert_eq!(u.pronouns.as_deref(), Some("she/her"));
        assert_eq!(u.accent_color, Some(0x1a2b3c));
        let pushed = &t.pushes()[0].1;
        assert_eq!(pushed.pronouns, "she/her");
        assert_eq!(pushed.accent_color, "#1a2b3c");

        let u = t
            .svc
            .update_profile(
                ANA,
                ProfileChanges {
                    accent_color: Some("".into()),
                    ..Default::default()
                },
            )
            .await
            .unwrap();
        assert_eq!(u.pronouns.as_deref(), Some("she/her"));
        assert_eq!(u.accent_color, None);
    }

    #[tokio::test]
    async fn bad_pronouns_or_color_rejected() {
        let t = setup();
        let bad_colors = ["red", "#12345", "#1234567", "123456", "#12345g", "#+12345"];
        for color in bad_colors {
            let changes = ProfileChanges {
                accent_color: Some(color.into()),
                ..Default::default()
            };
            assert!(t.svc.update_profile(ANA, changes).await.is_err(), "{color}");
        }
        for pronouns in ["p".repeat(41), "a\nb".into()] {
            let changes = ProfileChanges {
                pronouns: Some(pronouns),
                ..Default::default()
            };
            assert!(t.svc.update_profile(ANA, changes).await.is_err());
        }
        assert!(t.pushes().is_empty());
    }

    #[tokio::test]
    async fn banner_upload_replace_and_remove() {
        let t = setup();
        let avatar = t.svc.set_avatar_t(ANA, png(20, 20)).await.unwrap();
        let a = avatar.avatar_hex().unwrap();

        let first = t
            .svc
            .set_image(ANA, ProfileImage::Banner, png(100, 40))
            .await
            .unwrap();
        let b1 = first.banner_hex().unwrap();
        assert_eq!(
            first.avatar_hex().as_deref(),
            Some(a.as_str()),
            "avatar kept"
        );
        assert!(
            t.store
                .keys()
                .contains(&ProfileImage::Banner.key(ANA, &b1, 960))
        );
        assert_eq!(t.pushes().last().unwrap().1.banner_hash, b1);

        let second = t
            .svc
            .set_image(ANA, ProfileImage::Banner, png(50, 50))
            .await
            .unwrap();
        let b2 = second.banner_hex().unwrap();
        assert!(
            !t.store
                .keys()
                .contains(&ProfileImage::Banner.key(ANA, &b1, 960))
        );

        let url = t
            .svc
            .image_url(ANA, ProfileImage::Banner, &b2, None)
            .await
            .unwrap();
        assert!(url.ends_with(&format!("banners/{ANA}/{b2}/960.webp")));
        assert!(
            t.svc
                .image_url(ANA, ProfileImage::Banner, &b2, Some(128))
                .await
                .is_err()
        );
        assert!(
            t.svc
                .image_url(ANA, ProfileImage::Banner, &a, None)
                .await
                .is_err()
        );
        assert!(
            t.svc
                .image_url(ANA, ProfileImage::Avatar, &b2, None)
                .await
                .is_err()
        );

        t.svc.remove_image(ANA, ProfileImage::Banner).await.unwrap();
        assert_eq!(
            t.store.keys(),
            vec![
                ProfileImage::Avatar.key(ANA, &a, 128),
                ProfileImage::Avatar.key(ANA, &a, 512)
            ],
            "only the avatar is left"
        );
    }

    #[test]
    fn color_parse() {
        assert_eq!(parse_color("#000000", "c").unwrap(), Some(0));
        assert_eq!(parse_color("#FFFFFF", "c").unwrap(), Some(0xffffff));
        assert_eq!(parse_color("  ", "c").unwrap(), None);
    }

    #[test]
    fn status_emoji_rules() {
        for ok in [
            "😀",
            "👍🏽",
            "👨‍👩‍👧",
            "🏳️‍🌈",
            "❤️",
            "#️⃣",
            "1️⃣",
            "⭐",
            "☕",
            "⌚",
            "™️",
        ] {
            assert_eq!(parse_status_emoji(ok).unwrap(), Some(ok), "{ok}");
        }
        assert_eq!(parse_status_emoji(" ").unwrap(), None);
        for bad in ["a", "é", "あ", "™", "😀😀", "hi 😀", "1", "\u{7}"] {
            assert!(parse_status_emoji(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn link_rules() {
        let v = |xs: &[&str]| xs.iter().map(|x| x.to_string()).collect::<Vec<_>>();
        assert_eq!(
            parse_links(&v(&[" https://github.com/ana ", "https://GitHub.com/ana"])).unwrap(),
            v(&["https://github.com/ana"]),
            "trimmed, normalized and deduplicated"
        );
        assert!(parse_links(&[]).unwrap().is_empty());
        for bad in [
            "http://example.com",
            "javascript:alert(1)",
            "https://user:pw@example.com",
            "example.com",
            "",
        ] {
            assert!(parse_links(&v(&[bad])).is_err(), "{bad}");
        }
        let long = format!("https://example.com/{}", "a".repeat(200));
        assert!(parse_links(&v(&[&long])).is_err());
        assert!(parse_links(&v(&["https://a.com"; 6])).is_err());
    }

    #[tokio::test]
    async fn name_color_emoji_and_links_saved_and_pushed() {
        let t = setup();
        let u = t
            .svc
            .update_profile(
                ANA,
                ProfileChanges {
                    name_color: Some("#FF8800".into()),
                    status_emoji: Some("🎮".into()),
                    links: Some(vec!["https://ana.dev".into()]),
                    ..Default::default()
                },
            )
            .await
            .unwrap();
        assert_eq!(u.name_color, Some(0xff8800));
        assert_eq!(u.links, vec!["https://ana.dev/".to_string()]);
        let pushed = &t.pushes()[0].1;
        assert_eq!(pushed.name_color, "#ff8800");
        assert_eq!(pushed.status_emoji, "🎮");
        assert_eq!(pushed.links, vec!["https://ana.dev/".to_string()]);

        let u = t
            .svc
            .update_profile(
                ANA,
                ProfileChanges {
                    links: Some(vec![]),
                    ..Default::default()
                },
            )
            .await
            .unwrap();
        assert!(u.links.is_empty());
        assert_eq!(
            u.status_emoji.as_deref(),
            Some("🎮"),
            "untouched field kept"
        );
    }

    #[test]
    fn username_rules() {
        assert_eq!(normalize_username("  Adept_99 ").unwrap(), "adept_99");
        assert!(normalize_username("ab").is_err());
        assert!(normalize_username("has space").is_err());
        assert!(normalize_username("émoji").is_err());
        assert!(normalize_username(&"a".repeat(33)).is_err());
    }

    #[test]
    fn search_query_rules() {
        assert_eq!(normalize_search_query("  MoN ").unwrap(), "mon");
        assert_eq!(normalize_search_query("a").unwrap(), "a");
        assert!(normalize_search_query("   ").is_err());
        assert!(normalize_search_query("a%").is_err());
        assert!(normalize_search_query("a b").is_err());
        assert!(normalize_search_query(&"a".repeat(33)).is_err());
    }

    #[test]
    fn search_limit_defaults_and_caps() {
        assert_eq!(search_limit(None), 20);
        assert_eq!(search_limit(Some(0)), 1);
        assert_eq!(search_limit(Some(10)), 10);
        assert_eq!(search_limit(Some(500)), 50);
    }

    #[test]
    fn upper_bound_bumps_last_char() {
        assert_eq!(prefix_upper_bound("mon"), "moo");
        assert_eq!(prefix_upper_bound("az"), "a{");
        assert_eq!(prefix_upper_bound("a_"), "a`");
    }
}
