use chrono::{DateTime, Utc};

#[derive(Debug, Clone, sqlx::FromRow, serde::Serialize)]
pub struct Bot {
    #[serde(serialize_with = "crate::common::serialize_id")]
    pub id: i64,
    pub name: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, sqlx::FromRow)]
pub struct BotSession {
    pub bot_id: i64,
    pub key_id: i64,
}

pub enum AddToServer {
    Added,
    Banned,
    NotFound,
}

pub enum InsertKey {
    Added(KeyMetadata),
    TooMany,
    NotFound,
}

#[derive(Debug, Clone, sqlx::FromRow, serde::Serialize)]
pub struct KeyMetadata {
    #[serde(serialize_with = "crate::common::serialize_id")]
    pub id: i64,
    pub name: String,
    pub created_at: DateTime<Utc>,
    pub revoked_at: Option<DateTime<Utc>>,
}
