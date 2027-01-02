use async_trait::async_trait;
use sqlx::PgPool;

use super::models::{Phone, Preview};
use crate::common::error::RepoError;
use crate::{pg, sql};

#[async_trait]
pub trait PushRepo: Send + Sync {
    async fn save(&self, device_id: i64, token: &str, preview: Preview) -> Result<bool, RepoError>;
    async fn forget(&self, token: &str) -> Result<(), RepoError>;
    async fn forget_device(&self, device_id: i64) -> Result<(), RepoError>;
    async fn phones(&self, user_id: i64) -> Result<Vec<Phone>, RepoError>;
    async fn phones_for_message(
        &self,
        user_ids: &[i64],
        author_id: i64,
        conversation_id: i64,
    ) -> Result<Vec<Phone>, RepoError>;
    async fn phones_for_friend_request(
        &self,
        user_id: i64,
        from_id: i64,
    ) -> Result<Vec<Phone>, RepoError>;
}

#[derive(derive_more::Constructor)]
pub struct PgPushRepo {
    pool: PgPool,
}

// SAFETY: a phone whose login ended or expired must never get message text.
const LOGGED_IN_PHONES: &str = "SELECT d.user_id, d.push_token AS token, d.push_preview AS preview \
     FROM devices d JOIN users u ON u.id = d.user_id \
     LEFT JOIN notification_preferences p ON p.user_id = d.user_id \
     WHERE d.push_token IS NOT NULL AND d.revoked_at IS NULL \
     AND EXISTS (SELECT 1 FROM refresh_tokens r WHERE r.device_id = d.id \
                 AND r.used_at IS NULL AND r.expires_at > now()) \
     AND d.user_id = ANY($1)";

const ALLOWED: &str = "AND u.presence_preference <> 'do_not_disturb' \
     AND NOT EXISTS (SELECT 1 FROM user_blocks b \
                     WHERE b.blocker_id = d.user_id AND b.blocked_id = $2)";

#[async_trait]
impl PushRepo for PgPushRepo {
    #[tracing::instrument(name = "db UPDATE devices", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "UPDATE", db.collection.name = "devices"))]
    async fn save(&self, device_id: i64, token: &str, preview: Preview) -> Result<bool, RepoError> {
        let mut tx = self.pool.begin().await?;
        let sql = "SELECT id FROM devices WHERE (id = $1 AND revoked_at IS NULL) \
             OR push_token = $2 ORDER BY id FOR UPDATE";
        let locked: Vec<i64> = sql!(&mut *tx, scalar_all, sql, device_id, token)?;
        if !locked.contains(&device_id) {
            return Ok(false);
        }
        let sql = "UPDATE devices SET push_token = NULL WHERE push_token = $1 AND id <> $2";
        sql!(&mut *tx, exec, sql, token, device_id)?;
        let sql = "UPDATE devices SET push_token = $2, push_preview = $3 WHERE id = $1";
        sql!(&mut *tx, exec, sql, device_id, token, preview)?;
        tx.commit().await?;
        Ok(true)
    }

    async fn forget(&self, token: &str) -> Result<(), RepoError> {
        let sql = "UPDATE devices SET push_token = NULL WHERE push_token = $1";
        pg!(&self.pool, exec, "UPDATE devices", sql, token)?;
        Ok(())
    }

    async fn forget_device(&self, device_id: i64) -> Result<(), RepoError> {
        let sql = "UPDATE devices SET push_token = NULL WHERE id = $1";
        pg!(&self.pool, exec, "UPDATE devices", sql, device_id)?;
        Ok(())
    }

    async fn phones(&self, user_id: i64) -> Result<Vec<Phone>, RepoError> {
        pg!(
            &self.pool,
            all,
            "SELECT devices",
            LOGGED_IN_PHONES,
            &[user_id][..]
        )
    }

    async fn phones_for_message(
        &self,
        user_ids: &[i64],
        author_id: i64,
        conversation_id: i64,
    ) -> Result<Vec<Phone>, RepoError> {
        let sql = format!(
            "{LOGGED_IN_PHONES} {ALLOWED} AND COALESCE(p.messages, TRUE) \
             AND NOT EXISTS (SELECT 1 FROM conversation_notification_preferences m \
                             WHERE m.user_id = d.user_id AND m.conversation_id = $3)"
        );
        pg!(
            &self.pool,
            all,
            "SELECT devices",
            &sql,
            user_ids,
            author_id,
            conversation_id
        )
    }

    async fn phones_for_friend_request(
        &self,
        user_id: i64,
        from_id: i64,
    ) -> Result<Vec<Phone>, RepoError> {
        let sql = format!("{LOGGED_IN_PHONES} {ALLOWED} AND COALESCE(p.friend_requests, TRUE)");
        pg!(
            &self.pool,
            all,
            "SELECT devices",
            &sql,
            &[user_id][..],
            from_id
        )
    }
}
