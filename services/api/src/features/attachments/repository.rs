use async_trait::async_trait;
use chrono::{DateTime, Utc};
use sqlx::PgPool;

use super::models::{Attachment, Reserved, StorageCaps};
use crate::common::error::RepoError;
use crate::{pg, sql};

#[async_trait]
pub trait AttachmentRepo: Send + Sync {
    async fn insert(&self, a: &Attachment, caps: StorageCaps) -> Result<Reserved, RepoError>;
    async fn get(&self, id: i64) -> Result<Option<Attachment>, RepoError>;
    async fn put_chunk(
        &self,
        id: i64,
        idx: i32,
        blake3: &[u8],
        etag: &str,
    ) -> Result<(), RepoError>;
    async fn mark_ready(&self, id: i64) -> Result<bool, RepoError>;
    async fn claim(
        &self,
        ids: &[i64],
        uploader_id: i64,
        conversation_id: i64,
        message_id: i64,
    ) -> Result<Option<Vec<Attachment>>, RepoError>;
    async fn expire_for_message(
        &self,
        message_id: i64,
        uploader_id: i64,
        conversation_id: i64,
    ) -> Result<(), RepoError>;
    async fn find_dead(
        &self,
        now: DateTime<Utc>,
        stale_before: DateTime<Utc>,
        limit: i64,
    ) -> Result<Vec<Attachment>, RepoError>;
    async fn mark_deleting(
        &self,
        id: i64,
        now: DateTime<Utc>,
        stale_before: DateTime<Utc>,
    ) -> Result<bool, RepoError>;
    async fn delete(&self, id: i64) -> Result<(), RepoError>;
}

const STORAGE_LOCK: i64 = 0x5249_4654_4649_4c45;

#[derive(derive_more::Constructor)]
pub struct PgAttachmentRepo {
    pool: PgPool,
}

#[async_trait]
impl AttachmentRepo for PgAttachmentRepo {
    #[tracing::instrument(name = "db INSERT attachments", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "INSERT", db.collection.name = "attachments"))]
    async fn insert(&self, a: &Attachment, caps: StorageCaps) -> Result<Reserved, RepoError> {
        let mut tx = self.pool.begin().await?;
        // INVARIANT: one reservation at a time, or parallel uploads could pass the caps together.
        sql!(
            &mut *tx,
            exec,
            "SELECT pg_advisory_xact_lock($1)",
            STORAGE_LOCK
        )?;
        let sql = "SELECT COALESCE(SUM(size) FILTER (WHERE uploader_id = $1 \
               AND status <> 'deleting' AND expires_at > now()), 0)::BIGINT, \
             COALESCE(SUM(size), 0)::BIGINT FROM attachments";
        let (mine, total): (i64, i64) = sql!(&mut *tx, one, sql, a.uploader_id)?;
        if mine.saturating_add(a.size) > caps.per_user {
            return Ok(Reserved::UserFull);
        }
        if total.saturating_add(a.size) > caps.total {
            return Ok(Reserved::StorageFull);
        }
        let sql = "INSERT INTO attachments (id, conversation_id, uploader_id, message_id, filename, content_type, \
             size, chunk_size, chunk_count, object_key, upload_id, blake3, status, created_at, expires_at) \
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)";
        sql!(
            &mut *tx,
            exec,
            sql,
            a.id,
            a.conversation_id,
            a.uploader_id,
            a.message_id,
            &a.filename,
            &a.content_type,
            a.size,
            a.chunk_size,
            a.chunk_count,
            &a.object_key,
            &a.upload_id,
            &a.blake3,
            &a.status,
            a.created_at,
            a.expires_at
        )?;
        tx.commit().await?;
        Ok(Reserved::Saved)
    }

    async fn get(&self, id: i64) -> Result<Option<Attachment>, RepoError> {
        let sql = "SELECT * FROM attachments WHERE id = $1";
        pg!(&self.pool, opt, "SELECT attachments", sql, id)
    }

    async fn put_chunk(
        &self,
        id: i64,
        idx: i32,
        blake3: &[u8],
        etag: &str,
    ) -> Result<(), RepoError> {
        let sql = "INSERT INTO attachment_chunks (attachment_id, idx, blake3, etag) VALUES ($1, $2, $3, $4) \
             ON CONFLICT (attachment_id, idx) DO UPDATE SET blake3 = EXCLUDED.blake3, etag = EXCLUDED.etag";
        pg!(
            &self.pool,
            exec,
            "INSERT attachment_chunks",
            sql,
            id,
            idx,
            blake3,
            etag
        )?;
        Ok(())
    }

    async fn mark_ready(&self, id: i64) -> Result<bool, RepoError> {
        let sql = "UPDATE attachments SET status = 'ready' WHERE id = $1 AND status = 'uploading'";
        let done = pg!(&self.pool, exec, "UPDATE attachments", sql, id)?;
        Ok(done.rows_affected() == 1)
    }

    #[tracing::instrument(name = "db UPDATE attachments", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "UPDATE", db.collection.name = "attachments"))]
    async fn claim(
        &self,
        ids: &[i64],
        uploader_id: i64,
        conversation_id: i64,
        message_id: i64,
    ) -> Result<Option<Vec<Attachment>>, RepoError> {
        let mut tx = self.pool.begin().await?;
        let sql = "UPDATE attachments SET message_id = $1 \
             WHERE id = ANY($2) AND uploader_id = $3 AND conversation_id = $4 \
               AND status = 'ready' AND expires_at > now() \
               AND (message_id IS NULL OR message_id = $1) \
             RETURNING *";
        let claimed: Vec<Attachment> = sql!(
            &mut *tx,
            all,
            sql,
            message_id,
            ids,
            uploader_id,
            conversation_id
        )?;
        if claimed.len() != ids.len() {
            tx.rollback().await?;
            return Ok(None);
        }
        tx.commit().await?;
        Ok(Some(claimed))
    }

    async fn expire_for_message(
        &self,
        message_id: i64,
        uploader_id: i64,
        conversation_id: i64,
    ) -> Result<(), RepoError> {
        let sql = "UPDATE attachments SET expires_at = LEAST(expires_at, now()) \
             WHERE message_id = $1 AND uploader_id = $2 AND conversation_id = $3";
        pg!(
            &self.pool,
            exec,
            "UPDATE attachments",
            sql,
            message_id,
            uploader_id,
            conversation_id
        )?;
        Ok(())
    }

    async fn find_dead(
        &self,
        now: DateTime<Utc>,
        stale_before: DateTime<Utc>,
        limit: i64,
    ) -> Result<Vec<Attachment>, RepoError> {
        let sql = "SELECT * FROM attachments WHERE expires_at <= $1 \
             UNION \
             SELECT * FROM attachments WHERE message_id IS NULL AND created_at <= $2 \
             UNION \
             SELECT * FROM attachments WHERE status = 'deleting' \
             LIMIT $3";
        pg!(
            &self.pool,
            all,
            "SELECT attachments",
            sql,
            now,
            stale_before,
            limit
        )
    }

    async fn mark_deleting(
        &self,
        id: i64,
        now: DateTime<Utc>,
        stale_before: DateTime<Utc>,
    ) -> Result<bool, RepoError> {
        let sql = "UPDATE attachments SET status = 'deleting' WHERE id = $1 AND ( \
               status = 'deleting' OR expires_at <= $2 \
               OR (message_id IS NULL AND created_at <= $3))";
        let done = pg!(
            &self.pool,
            exec,
            "UPDATE attachments",
            sql,
            id,
            now,
            stale_before
        )?;
        Ok(done.rows_affected() == 1)
    }

    async fn delete(&self, id: i64) -> Result<(), RepoError> {
        let sql = "DELETE FROM attachments WHERE id = $1";
        pg!(&self.pool, exec, "DELETE attachments", sql, id)?;
        Ok(())
    }
}
