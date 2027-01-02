use serde::{Deserialize, Serialize};

use super::models::User;

// INVARIANT: expose only public profile fields and keep Snowflakes precise in JavaScript.
impl Serialize for User {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        use serde::ser::SerializeStruct;

        let mut profile = serializer.serialize_struct("User", 12)?;
        profile.serialize_field("id", &self.id.to_string())?;
        profile.serialize_field("username", &self.username)?;
        profile.serialize_field("display_name", &self.display_name)?;
        profile.serialize_field("bio", &self.bio)?;
        profile.serialize_field("custom_status", &self.custom_status)?;
        profile.serialize_field("avatar_hash", &self.avatar_hex())?;
        profile.serialize_field("banner_hash", &self.banner_hex())?;
        profile.serialize_field("accent_color", &self.accent_hex())?;
        profile.serialize_field("pronouns", &self.pronouns)?;
        profile.serialize_field("name_color", &self.name_color_hex())?;
        profile.serialize_field("status_emoji", &self.status_emoji)?;
        profile.serialize_field("links", &self.links)?;
        profile.end()
    }
}

impl From<&User> for protocol::v1::User {
    fn from(u: &User) -> Self {
        Self {
            id: u.id as u64,
            username: u.username.clone().unwrap_or_default(),
            display_name: u.display_name.clone().unwrap_or_default(),
            avatar_hash: u.avatar_hex().unwrap_or_default(),
            bio: u.bio.clone().unwrap_or_default(),
            custom_status: u.custom_status.clone().unwrap_or_default(),
            banner_hash: u.banner_hex().unwrap_or_default(),
            accent_color: u.accent_hex().unwrap_or_default(),
            pronouns: u.pronouns.clone().unwrap_or_default(),
            name_color: u.name_color_hex().unwrap_or_default(),
            status_emoji: u.status_emoji.clone().unwrap_or_default(),
            links: u.links.clone(),
        }
    }
}

#[derive(Debug, Deserialize)]
pub struct SetUsernameRequest {
    pub username: String,
}

#[derive(Debug, Deserialize)]
pub struct SearchUsersQuery {
    pub q: String,
    pub limit: Option<u32>,
}

#[derive(Debug, Deserialize)]
pub struct ImageQuery {
    pub size: Option<u32>,
}

#[derive(Debug, Serialize)]
pub struct ImageUrlDto {
    pub url: String,
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn public_profile_keeps_string_ids_hex_values_and_nulls() {
        let user = User {
            id: 9_007_199_254_740_993,
            username: Some("ana".into()),
            display_name: None,
            bio: None,
            custom_status: None,
            avatar_hash: Some(vec![0, 171]),
            banner_hash: None,
            accent_color: Some(0x000abc),
            pronouns: None,
            name_color: Some(0xff8800),
            status_emoji: None,
            links: vec!["https://ana.dev/".into()],
        };
        assert_eq!(
            json!(user),
            json!({
                "id": "9007199254740993", "username": "ana", "display_name": null,
                "bio": null, "custom_status": null, "avatar_hash": "00ab",
                "banner_hash": null, "accent_color": "#000abc", "pronouns": null,
                "name_color": "#ff8800", "status_emoji": null, "links": ["https://ana.dev/"]
            })
        );
    }
}
