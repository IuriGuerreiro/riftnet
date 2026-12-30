use std::collections::BTreeMap;

use serde::Deserialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, sqlx::Type)]
#[serde(rename_all = "snake_case")]
#[sqlx(type_name = "text", rename_all = "snake_case")]
pub enum Preview {
    Full,
    Sender,
    Hidden,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RegisterPush {
    pub token: String,
    pub preview: Preview,
}

#[derive(Debug, Clone, PartialEq, Eq, sqlx::FromRow)]
pub struct Phone {
    pub user_id: i64,
    pub token: String,
    pub preview: Preview,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Push {
    pub urgent: bool,
    pub data: BTreeMap<&'static str, String>,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Event {
    Message {
        to: Vec<i64>,
        message: protocol::v1::Message,
    },
    FriendRequest {
        to: i64,
        from: protocol::v1::User,
    },
    Clear {
        user_id: i64,
        tag: String,
    },
}

pub fn conversation_tag(id: u64) -> String {
    format!("conv:{id}")
}

pub fn friend_request_tag(user_id: u64) -> String {
    format!("friend-request:{user_id}")
}

impl Event {
    pub fn tag(&self) -> String {
        match self {
            Self::Message { message, .. } => conversation_tag(message.conversation_id),
            Self::FriendRequest { from, .. } => friend_request_tag(from.id),
            Self::Clear { tag, .. } => tag.clone(),
        }
    }
}
