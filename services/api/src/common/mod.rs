pub mod db;
pub mod disk;
pub mod error;
pub mod events;
pub mod mailer;
pub mod middleware;
pub mod redis;
pub mod scylla;
pub mod secrets;
pub mod shutdown;
pub mod storage;
pub mod upload;
pub mod user_limits;
pub mod window;

// INVARIANT: Snowflake IDs must survive JavaScript's number precision limit.
pub fn serialize_id<S: serde::Serializer>(id: &i64, serializer: S) -> Result<S::Ok, S::Error> {
    serializer.collect_str(id)
}

pub fn serialize_ids<S: serde::Serializer>(ids: &[i64], serializer: S) -> Result<S::Ok, S::Error> {
    serializer.collect_seq(ids.iter().map(i64::to_string))
}
