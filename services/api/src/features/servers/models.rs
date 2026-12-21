use serde::Serialize;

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
    pub is_owner: bool,
}

#[derive(Serialize)]
pub struct CreatedServer {
    pub server: Server,
    pub default_channel: Server,
}

#[derive(sqlx::FromRow, Serialize)]
pub struct ServerMember {
    #[serde(serialize_with = "crate::common::serialize_id")]
    pub id: i64,
    pub name: String,
    pub is_owner: bool,
}

#[derive(sqlx::FromRow)]
pub struct Author {
    pub id: i64,
    pub name: String,
    pub is_bot: bool,
}

pub enum ChannelWrite {
    Saved(Server),
    NotFound,
    LimitReached,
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
