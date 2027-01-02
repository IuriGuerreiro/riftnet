use serde::Serialize;

use super::permissions::Permissions;

#[derive(Serialize)]
pub struct Server {
    #[serde(serialize_with = "crate::common::serialize_id")]
    pub id: i64,
    pub name: String,
}

#[derive(Serialize)]
pub struct ServerMembership {
    #[serde(flatten)]
    pub server: Server,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub icon_hash: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub banner_hash: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub nickname: Option<String>,
    pub is_owner: bool,
    pub permissions: Permissions,
    pub rank: i32,
}

#[derive(Serialize)]
pub struct CreatedServer {
    pub server: Server,
    pub default_channel: Channel,
}

#[derive(Debug, sqlx::FromRow, Serialize)]
pub struct Channel {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub category_id: Option<String>,
    #[serde(serialize_with = "crate::common::serialize_id")]
    pub id: i64,
    pub name: String,
    pub can_post: bool,
    #[serde(serialize_with = "crate::common::serialize_ids")]
    pub view_role_ids: Vec<i64>,
    #[serde(serialize_with = "crate::common::serialize_ids")]
    pub post_role_ids: Vec<i64>,
}

#[derive(sqlx::FromRow)]
pub struct ChannelGrant {
    pub server_id: i64,
    pub can_post: bool,
}

#[derive(Clone, Debug, Default)]
pub struct ChannelAccess {
    pub view_role_ids: Vec<i64>,
    pub post_role_ids: Vec<i64>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, sqlx::Type)]
#[serde(rename_all = "snake_case")]
#[sqlx(type_name = "text", rename_all = "snake_case")]
pub enum RoleKind {
    Everyone,
    Custom,
    Admin,
}

#[derive(Debug, sqlx::FromRow, Serialize)]
pub struct Role {
    #[serde(serialize_with = "crate::common::serialize_id")]
    pub id: i64,
    pub kind: RoleKind,
    pub name: String,
    pub color: i32,
    pub permissions: Permissions,
    pub position: i32,
}

#[derive(sqlx::FromRow, Serialize)]
pub struct ServerMember {
    #[serde(serialize_with = "crate::common::serialize_id")]
    pub id: i64,
    pub name: String,
    pub nickname: Option<String>,
    pub name_color: Option<i32>,
    pub is_owner: bool,
    #[serde(serialize_with = "crate::common::serialize_ids")]
    pub role_ids: Vec<i64>,
}

#[derive(sqlx::FromRow)]
pub struct Author {
    pub id: i64,
    pub name: String,
    pub is_bot: bool,
}

pub enum LeaveOutcome {
    Left,
    Owner,
    NotFound,
}

pub enum JoinOutcome {
    Joined(Server),
    Banned,
    NotFound,
}
