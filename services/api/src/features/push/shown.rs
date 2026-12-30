use async_trait::async_trait;
use redis::AsyncCommands;
use redis::aio::ConnectionManager;

const TTL_SECS: u64 = 7 * 24 * 60 * 60;

#[async_trait]
pub trait ShownStore: Send + Sync {
    async fn mark(&self, user_id: i64, tag: &str) -> anyhow::Result<()>;
    async fn take(&self, user_id: i64, tag: &str) -> anyhow::Result<bool>;
}

#[derive(derive_more::Constructor)]
pub struct RedisShownStore {
    conn: ConnectionManager,
}

fn key(user_id: i64, tag: &str) -> String {
    format!("push:shown:{user_id}:{tag}")
}

#[async_trait]
impl ShownStore for RedisShownStore {
    async fn mark(&self, user_id: i64, tag: &str) -> anyhow::Result<()> {
        let mut conn = self.conn.clone();
        Ok(conn.set_ex(key(user_id, tag), 1, TTL_SECS).await?)
    }

    async fn take(&self, user_id: i64, tag: &str) -> anyhow::Result<bool> {
        let mut conn = self.conn.clone();
        let deleted: u32 = conn.del(key(user_id, tag)).await?;
        Ok(deleted > 0)
    }
}
