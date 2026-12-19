use async_trait::async_trait;
use sqlx::PgPool;

use super::models::PresencePreference;
use crate::common::error::RepoError;
use crate::sql;

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct SavedPreference {
    pub user_id: i64,
    pub preference: PresencePreference,
    pub version: i64,
}

#[async_trait]
pub trait PreferenceRepository: Send + Sync {
    async fn pending(&self) -> Result<Vec<SavedPreference>, RepoError>;
    async fn acknowledge(&self, user_id: i64, version: i64) -> Result<(), RepoError>;
    async fn get_many(&self, ids: &[i64]) -> Result<Vec<SavedPreference>, RepoError>;
    async fn set(
        &self,
        user_id: i64,
        preference: PresencePreference,
    ) -> Result<SavedPreference, RepoError>;
}

pub struct PgPreferenceRepository {
    pool: PgPool,
}

impl PgPreferenceRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

#[async_trait]
impl PreferenceRepository for PgPreferenceRepository {
    async fn pending(&self) -> Result<Vec<SavedPreference>, RepoError> {
        let sql = "SELECT u.id AS user_id, u.presence_preference AS preference, u.presence_version AS version FROM presence_preference_updates p JOIN users u ON u.id = p.user_id ORDER BY p.user_id LIMIT 100";
        sql!(&self.pool, all, sql)
    }

    async fn acknowledge(&self, user_id: i64, version: i64) -> Result<(), RepoError> {
        let sql = "DELETE FROM presence_preference_updates WHERE user_id = $1 AND version <= $2";
        sql!(&self.pool, exec, sql, user_id, version)?;
        Ok(())
    }

    async fn get_many(&self, ids: &[i64]) -> Result<Vec<SavedPreference>, RepoError> {
        let sql = "SELECT id AS user_id, presence_preference AS preference, presence_version AS version FROM users WHERE id = ANY($1)";
        sql!(&self.pool, all, sql, ids)
    }

    async fn set(
        &self,
        user_id: i64,
        preference: PresencePreference,
    ) -> Result<SavedPreference, RepoError> {
        let sql = "WITH saved AS (UPDATE users SET presence_preference = $2, presence_version = presence_version + 1 WHERE id = $1 RETURNING id AS user_id, presence_preference AS preference, presence_version AS version), queued AS (INSERT INTO presence_preference_updates (user_id, version) SELECT user_id, version FROM saved ON CONFLICT (user_id) DO UPDATE SET version = EXCLUDED.version) SELECT * FROM saved";
        sql!(&self.pool, one, sql, user_id, preference)
    }
}
