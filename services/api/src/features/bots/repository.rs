use sqlx::PgPool;

use super::models::{AddToServer, Bot, BotSession, InsertKey, KeyMetadata};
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
    pub async fn create(
        &self,
        owner: i64,
        name: &str,
        id: i64,
        max: i64,
    ) -> Result<Option<Bot>, RepoError> {
        let mut tx = self.pool.begin().await?;
        // INVARIANT: lock the owner before counting, or parallel creates can pass the cap.
        let sql = "SELECT id FROM users WHERE id = $1 FOR NO KEY UPDATE";
        sql!(&mut *tx, exec, sql, owner)?;
        let sql = "SELECT count(*) FROM bots WHERE owner_user_id = $1";
        let count: i64 = sql!(&mut *tx, scalar, sql, owner)?;
        if count >= max {
            return Ok(None);
        }
        let sql = "INSERT INTO users (id, display_name, is_bot) VALUES ($1, $2, true)";
        sql!(&mut *tx, exec, sql, id, name)?;
        let sql = "INSERT INTO bots (id, owner_user_id, name) VALUES ($1, $2, $3)
             RETURNING id, name, created_at";
        let bot = sql!(&mut *tx, one, sql, id, owner, name)?;
        tx.commit().await?;
        Ok(Some(bot))
    }

    pub async fn list(&self, owner: i64) -> Result<Vec<Bot>, RepoError> {
        let sql = "SELECT b.id, u.display_name AS name, b.created_at
             FROM bots b JOIN users u ON u.id = b.id
             WHERE b.owner_user_id = $1 ORDER BY b.id";
        pg!(&self.pool, all, "SELECT bots", sql, owner)
    }

    #[tracing::instrument(name = "db INSERT bot_api_keys", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "INSERT", db.collection.name = "bot_api_keys"))]
    pub async fn insert_key(
        &self,
        owner: i64,
        bot_id: i64,
        name: &str,
        id: i64,
        hash: &[u8],
        max: i64,
    ) -> Result<InsertKey, RepoError> {
        let mut tx = self.pool.begin().await?;
        // INVARIANT: lock the bot before counting, or parallel requests can pass the cap.
        let sql = "SELECT id FROM bots WHERE id = $1 AND owner_user_id = $2 FOR NO KEY UPDATE";
        let found: Option<i64> = sql!(&mut *tx, scalar_opt, sql, bot_id, owner)?;
        if found.is_none() {
            return Ok(InsertKey::NotFound);
        }
        let sql = "SELECT count(*) FROM bot_api_keys WHERE bot_id = $1 AND revoked_at IS NULL";
        let count: i64 = sql!(&mut *tx, scalar, sql, bot_id)?;
        if count >= max {
            return Ok(InsertKey::TooMany);
        }
        let sql = "INSERT INTO bot_api_keys (id, bot_id, name, token_hash) VALUES ($1, $2, $3, $4)
             RETURNING id, name, created_at, revoked_at";
        let key = sql!(&mut *tx, one, sql, id, bot_id, name, hash)?;
        tx.commit().await?;
        Ok(InsertKey::Added(key))
    }

    #[tracing::instrument(name = "db SELECT bot_api_keys", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "SELECT", db.collection.name = "bot_api_keys"))]
    pub async fn list_keys(
        &self,
        owner: i64,
        bot_id: i64,
    ) -> Result<Option<Vec<KeyMetadata>>, RepoError> {
        if !self.is_owner(owner, bot_id).await? {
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

    pub async fn is_owner(&self, owner: i64, bot_id: i64) -> Result<bool, RepoError> {
        let sql = "SELECT EXISTS (SELECT FROM bots WHERE id = $1 AND owner_user_id = $2)";
        pg!(&self.pool, scalar, "SELECT bots", sql, bot_id, owner)
    }

    pub async fn add_to_server(
        &self,
        owner: i64,
        bot_id: i64,
        server_id: i64,
    ) -> Result<AddToServer, RepoError> {
        let mut tx = self.pool.begin().await?;
        // INVARIANT: lock the server row like ban_member does, so a ban can't land in between.
        let sql = "SELECT s.id FROM servers s
             JOIN server_members m ON m.server_id = s.id
             JOIN bots b ON b.owner_user_id = m.user_id
             WHERE s.id = $1 AND m.user_id = $2 AND m.role = 'owner' AND b.id = $3
             FOR SHARE OF s, m";
        let allowed: Option<i64> = sql!(&mut *tx, scalar_opt, sql, server_id, owner, bot_id)?;
        if allowed.is_none() {
            return Ok(AddToServer::NotFound);
        }
        let sql = "SELECT EXISTS (SELECT FROM server_bans WHERE server_id = $1 AND user_id = $2)";
        let banned: bool = sql!(&mut *tx, scalar, sql, server_id, bot_id)?;
        if banned {
            return Ok(AddToServer::Banned);
        }
        let sql = "INSERT INTO server_members (server_id, user_id, role) VALUES ($1, $2, 'member')
             ON CONFLICT (server_id, user_id) DO NOTHING";
        sql!(&mut *tx, exec, sql, server_id, bot_id)?;
        tx.commit().await?;
        Ok(AddToServer::Added)
    }

    pub async fn find_session(&self, hash: &[u8]) -> Result<Option<BotSession>, RepoError> {
        let sql = "SELECT bot_id, id AS key_id FROM bot_api_keys
             WHERE token_hash = $1 AND revoked_at IS NULL";
        pg!(&self.pool, opt, "SELECT bot_api_keys", sql, hash)
    }

    pub async fn is_key_revoked(&self, key_id: i64) -> Result<bool, RepoError> {
        let sql = "SELECT revoked_at IS NOT NULL FROM bot_api_keys WHERE id = $1";
        let revoked: Option<bool> =
            pg!(&self.pool, scalar_opt, "SELECT bot_api_keys", sql, key_id)?;
        Ok(revoked.unwrap_or(true))
    }

    pub async fn find_by_token_hash(&self, hash: &[u8]) -> Result<Option<Bot>, RepoError> {
        let sql = "SELECT b.id, u.display_name AS name, b.created_at
             FROM bot_api_keys k JOIN bots b ON b.id = k.bot_id JOIN users u ON u.id = b.id
             WHERE k.token_hash = $1 AND k.revoked_at IS NULL";
        pg!(&self.pool, opt, "SELECT bot_api_keys", sql, hash)
    }
}
