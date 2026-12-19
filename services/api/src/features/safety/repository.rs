use std::collections::HashSet;

use async_trait::async_trait;
use sqlx::PgPool;

use super::models::NewReport;
use crate::common::error::RepoError;
use crate::pg;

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
    async fn block(&self, blocker: i64, blocked: i64) -> Result<(), RepoError> {
        let sql = "INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2) \
             ON CONFLICT DO NOTHING";
        pg!(
            &self.pool,
            exec,
            "INSERT user_blocks",
            sql,
            blocker,
            blocked
        )?;
        Ok(())
    }

    async fn unblock(&self, blocker: i64, blocked: i64) -> Result<bool, RepoError> {
        let sql = "DELETE FROM user_blocks WHERE blocker_id = $1 AND blocked_id = $2";
        let done = pg!(
            &self.pool,
            exec,
            "DELETE user_blocks",
            sql,
            blocker,
            blocked
        )?;
        Ok(done.rows_affected() > 0)
    }

    async fn list(&self, blocker: i64) -> Result<Vec<i64>, RepoError> {
        let sql = "SELECT blocked_id FROM user_blocks \
             WHERE blocker_id = $1 ORDER BY created_at DESC";
        pg!(&self.pool, scalar_all, "SELECT user_blocks", sql, blocker)
    }

    async fn between(&self, a: i64, b: i64) -> Result<bool, RepoError> {
        let sql = "SELECT EXISTS (SELECT 1 FROM user_blocks \
             WHERE (blocker_id = $1 AND blocked_id = $2) \
                OR (blocker_id = $2 AND blocked_id = $1))";
        pg!(&self.pool, scalar, "SELECT user_blocks", sql, a, b)
    }

    async fn related(&self, user: i64) -> Result<HashSet<i64>, RepoError> {
        let sql = "SELECT blocked_id FROM user_blocks WHERE blocker_id = $1 \
             UNION \
             SELECT blocker_id FROM user_blocks WHERE blocked_id = $1";
        let ids: Vec<i64> = pg!(&self.pool, scalar_all, "SELECT user_blocks", sql, user)?;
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
    pub async fn create(&self, report: &NewReport) -> Result<(), RepoError> {
        let sql = "INSERT INTO user_reports \
             (id, reporter_id, target_id, conversation_id, message_id, reason, note) \
             VALUES ($1, $2, $3, $4, $5, $6, $7)";
        pg!(
            &self.pool,
            exec,
            "INSERT user_reports",
            sql,
            report.id,
            report.reporter_id,
            report.target_id,
            report.message.map(|m| m.0),
            report.message.map(|m| m.1),
            &report.reason,
            &report.note
        )?;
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
