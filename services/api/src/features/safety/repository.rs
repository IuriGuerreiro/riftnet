use std::collections::HashSet;

use async_trait::async_trait;
use sqlx::PgPool;

use super::models::NewReport;
use crate::common::error::RepoError;

#[async_trait]
pub trait BlockRepo: Send + Sync {
    async fn block(&self, blocker: i64, blocked: i64) -> Result<(), RepoError>;
    async fn unblock(&self, blocker: i64, blocked: i64) -> Result<bool, RepoError>;
    async fn list(&self, blocker: i64) -> Result<Vec<i64>, RepoError>;
    async fn between(&self, a: i64, b: i64) -> Result<bool, RepoError>;
    async fn related(&self, user: i64) -> Result<HashSet<i64>, RepoError>;
}

pub struct PgBlockRepo {
    pool: PgPool,
}

impl PgBlockRepo {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

#[async_trait]
impl BlockRepo for PgBlockRepo {
    #[tracing::instrument(name = "db INSERT user_blocks", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "INSERT", db.collection.name = "user_blocks"))]
    async fn block(&self, blocker: i64, blocked: i64) -> Result<(), RepoError> {
        sqlx::query(
            "INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2) \
             ON CONFLICT DO NOTHING",
        )
        .bind(blocker)
        .bind(blocked)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    #[tracing::instrument(name = "db DELETE user_blocks", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "DELETE", db.collection.name = "user_blocks"))]
    async fn unblock(&self, blocker: i64, blocked: i64) -> Result<bool, RepoError> {
        let done = sqlx::query("DELETE FROM user_blocks WHERE blocker_id = $1 AND blocked_id = $2")
            .bind(blocker)
            .bind(blocked)
            .execute(&self.pool)
            .await?;
        Ok(done.rows_affected() > 0)
    }

    #[tracing::instrument(name = "db SELECT user_blocks", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "SELECT", db.collection.name = "user_blocks"))]
    async fn list(&self, blocker: i64) -> Result<Vec<i64>, RepoError> {
        Ok(sqlx::query_scalar(
            "SELECT blocked_id FROM user_blocks \
             WHERE blocker_id = $1 ORDER BY created_at DESC",
        )
        .bind(blocker)
        .fetch_all(&self.pool)
        .await?)
    }

    #[tracing::instrument(name = "db SELECT user_blocks", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "SELECT", db.collection.name = "user_blocks"))]
    async fn between(&self, a: i64, b: i64) -> Result<bool, RepoError> {
        Ok(sqlx::query_scalar(
            "SELECT EXISTS (SELECT 1 FROM user_blocks \
             WHERE (blocker_id = $1 AND blocked_id = $2) \
                OR (blocker_id = $2 AND blocked_id = $1))",
        )
        .bind(a)
        .bind(b)
        .fetch_one(&self.pool)
        .await?)
    }

    #[tracing::instrument(name = "db SELECT user_blocks", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "SELECT", db.collection.name = "user_blocks"))]
    async fn related(&self, user: i64) -> Result<HashSet<i64>, RepoError> {
        let ids: Vec<i64> = sqlx::query_scalar(
            "SELECT blocked_id FROM user_blocks WHERE blocker_id = $1 \
             UNION \
             SELECT blocker_id FROM user_blocks WHERE blocked_id = $1",
        )
        .bind(user)
        .fetch_all(&self.pool)
        .await?;
        Ok(ids.into_iter().collect())
    }
}

pub struct PgReportRepo {
    pool: PgPool,
}

impl PgReportRepo {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

impl PgReportRepo {
    #[tracing::instrument(name = "db INSERT user_reports", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "INSERT", db.collection.name = "user_reports"))]
    pub async fn create(&self, report: &NewReport) -> Result<(), RepoError> {
        sqlx::query(
            "INSERT INTO user_reports \
             (id, reporter_id, target_id, conversation_id, message_id, reason, note) \
             VALUES ($1, $2, $3, $4, $5, $6, $7)",
        )
        .bind(report.id)
        .bind(report.reporter_id)
        .bind(report.target_id)
        .bind(report.message.map(|m| m.0))
        .bind(report.message.map(|m| m.1))
        .bind(&report.reason)
        .bind(&report.note)
        .execute(&self.pool)
        .await?;
        Ok(())
    }
}

#[cfg(test)]
#[derive(Default)]
pub struct MemoryBlockRepo {
    rows: std::sync::Mutex<Vec<(i64, i64)>>,
}

#[cfg(test)]
#[async_trait]
impl BlockRepo for MemoryBlockRepo {
    async fn block(&self, blocker: i64, blocked: i64) -> Result<(), RepoError> {
        let mut rows = self.rows.lock().unwrap();
        if !rows.contains(&(blocker, blocked)) {
            rows.push((blocker, blocked));
        }
        Ok(())
    }
    async fn unblock(&self, blocker: i64, blocked: i64) -> Result<bool, RepoError> {
        let mut rows = self.rows.lock().unwrap();
        let before = rows.len();
        rows.retain(|row| *row != (blocker, blocked));
        Ok(rows.len() < before)
    }
    async fn list(&self, blocker: i64) -> Result<Vec<i64>, RepoError> {
        let rows = self.rows.lock().unwrap();
        Ok(rows
            .iter()
            .rev()
            .filter(|(from, _)| *from == blocker)
            .map(|(_, to)| *to)
            .collect())
    }
    async fn between(&self, a: i64, b: i64) -> Result<bool, RepoError> {
        let rows = self.rows.lock().unwrap();
        Ok(rows.contains(&(a, b)) || rows.contains(&(b, a)))
    }
    async fn related(&self, user: i64) -> Result<HashSet<i64>, RepoError> {
        Ok(self
            .rows
            .lock()
            .unwrap()
            .iter()
            .filter_map(|(from, to)| match (*from == user, *to == user) {
                (true, _) => Some(*to),
                (_, true) => Some(*from),
                _ => None,
            })
            .collect())
    }
}
