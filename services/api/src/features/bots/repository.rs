use sqlx::PgPool;

use super::models::{Bot, KeyMetadata};
use crate::common::error::RepoError;
use crate::{pg, sql};

pub struct PgBotRepo {
    pool: PgPool,
}

impl PgBotRepo {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }

    #[tracing::instrument(name = "db INSERT bots", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "INSERT", db.collection.name = "bots"))]
    pub async fn create(&self, owner: i64, name: &str, id: i64) -> Result<Bot, RepoError> {
        let mut tx = self.pool.begin().await?;
        let sql = "INSERT INTO users (id, display_name, is_bot) VALUES ($1, $2, true)";
        sql!(&mut *tx, exec, sql, id, name)?;
        let sql = "INSERT INTO bots (id, owner_user_id, name) VALUES ($1, $2, $3)
             RETURNING id, name, created_at";
        let bot = sql!(&mut *tx, one, sql, id, owner, name)?;
        tx.commit().await?;
        Ok(bot)
    }

    pub async fn list(&self, owner: i64) -> Result<Vec<Bot>, RepoError> {
        let sql = "SELECT b.id, u.display_name AS name, b.created_at
             FROM bots b JOIN users u ON u.id = b.id
             WHERE b.owner_user_id = $1 ORDER BY b.id";
        pg!(&self.pool, all, "SELECT bots", sql, owner)
    }

    pub async fn insert_key(
        &self,
        owner: i64,
        bot_id: i64,
        name: &str,
        id: i64,
        hash: &[u8],
    ) -> Result<Option<KeyMetadata>, RepoError> {
        let sql = "INSERT INTO bot_api_keys (id, bot_id, name, token_hash)
             SELECT $1, id, $4, $5 FROM bots WHERE id = $2 AND owner_user_id = $3
             RETURNING id, name, created_at, revoked_at";
        let key = pg!(
            &self.pool,
            opt,
            "INSERT bot_api_keys",
            sql,
            id,
            bot_id,
            owner,
            name,
            hash
        )?;
        Ok(key)
    }

    #[tracing::instrument(name = "db SELECT bot_api_keys", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "SELECT", db.collection.name = "bot_api_keys"))]
    pub async fn list_keys(
        &self,
        owner: i64,
        bot_id: i64,
    ) -> Result<Option<Vec<KeyMetadata>>, RepoError> {
        let sql = "SELECT EXISTS (SELECT FROM bots WHERE id = $1 AND owner_user_id = $2)";
        let owned: bool = sql!(&self.pool, scalar, sql, bot_id, owner)?;
        if !owned {
            return Ok(None);
        }

        let sql = "SELECT k.id, k.name, k.created_at, k.revoked_at
             FROM bot_api_keys k JOIN bots b ON b.id = k.bot_id
             WHERE b.id = $1 AND b.owner_user_id = $2 ORDER BY k.id";
        sql!(&self.pool, all, sql, bot_id, owner).map(Some)
    }

    pub async fn revoke_key(
        &self,
        owner: i64,
        bot_id: i64,
        key_id: i64,
    ) -> Result<bool, RepoError> {
        let sql = "UPDATE bot_api_keys k SET revoked_at = COALESCE(k.revoked_at, now())
             FROM bots b WHERE b.id = k.bot_id AND b.id = $1 AND k.id = $2 AND b.owner_user_id = $3";
        let result = pg!(
            &self.pool,
            exec,
            "UPDATE bot_api_keys",
            sql,
            bot_id,
            key_id,
            owner
        )?;
        Ok(result.rows_affected() != 0)
    }

    pub async fn find_by_token_hash(&self, hash: &[u8]) -> Result<Option<Bot>, RepoError> {
        let sql = "SELECT b.id, u.display_name AS name, b.created_at
             FROM bot_api_keys k JOIN bots b ON b.id = k.bot_id JOIN users u ON u.id = b.id
             WHERE k.token_hash = $1 AND k.revoked_at IS NULL";
        pg!(&self.pool, opt, "SELECT bot_api_keys", sql, hash)
    }
}
