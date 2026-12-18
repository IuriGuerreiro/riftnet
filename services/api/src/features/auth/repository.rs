use async_trait::async_trait;
use chrono::{DateTime, Utc};
use sqlx::PgPool;

use super::models::{
    Account, CodePurpose, Credentials, DeviceRecord, NewDevice, RefreshTokenRecord,
};
use crate::common::error::RepoError;
use crate::features::users::models::User;
use crate::{pg, sql};

#[async_trait]
pub trait AuthRepo: Send + Sync {
    async fn find_credentials(&self, email: &str) -> Result<Option<Credentials>, RepoError>;
    async fn create_user(
        &self,
        id: i64,
        email: &str,
        password_hash: &str,
    ) -> Result<User, RepoError>;
    async fn set_password_hash(&self, user_id: i64, password_hash: &str) -> Result<(), RepoError>;
    async fn find_password_hash(&self, user_id: i64) -> Result<Option<String>, RepoError>;
    async fn list_active_devices(&self, user_id: i64) -> Result<Vec<DeviceRecord>, RepoError>;
    async fn revoke_user_device(&self, user_id: i64, device_id: i64) -> Result<bool, RepoError>;
    async fn revoke_other_devices(&self, user_id: i64, keep: i64) -> Result<Vec<i64>, RepoError>;
    async fn find_account(&self, user_id: i64) -> Result<Option<Account>, RepoError>;
    async fn store_code(
        &self,
        user_id: i64,
        purpose: CodePurpose,
        code_hash: &[u8],
        expires_at: DateTime<Utc>,
    ) -> Result<(), RepoError>;
    async fn consume_code(
        &self,
        user_id: i64,
        purpose: CodePurpose,
        code_hash: &[u8],
        max_attempts: i32,
    ) -> Result<bool, RepoError>;
    async fn change_email(
        &self,
        user_id: i64,
        old: Option<&str>,
        email: &str,
        password_hash: &str,
    ) -> Result<bool, RepoError>;
    async fn mark_email_verified(&self, user_id: i64) -> Result<(), RepoError>;
    async fn reset_password(
        &self,
        user_id: i64,
        email: &str,
        password_hash: &str,
    ) -> Result<Option<Vec<i64>>, RepoError>;
    async fn create_device(
        &self,
        id: i64,
        user_id: i64,
        device: &NewDevice,
    ) -> Result<(), RepoError>;
    async fn insert_refresh_token(
        &self,
        id: i64,
        device_id: i64,
        hash: &[u8],
        expires_at: DateTime<Utc>,
    ) -> Result<(), RepoError>;
    async fn find_refresh_token(
        &self,
        hash: &[u8],
    ) -> Result<Option<RefreshTokenRecord>, RepoError>;
    async fn rotate_refresh_token(
        &self,
        old_id: i64,
        new_id: i64,
        device_id: i64,
        new_hash: &[u8],
        expires_at: DateTime<Utc>,
    ) -> Result<bool, RepoError>;
    async fn revoke_device(&self, device_id: i64) -> Result<(), RepoError>;
    async fn is_device_revoked(&self, device_id: i64) -> Result<bool, RepoError>;
}

#[derive(derive_more::Constructor)]
pub struct PgAuthRepo {
    pool: PgPool,
}

#[async_trait]
impl AuthRepo for PgAuthRepo {
    async fn find_credentials(&self, email: &str) -> Result<Option<Credentials>, RepoError> {
        let sql = "SELECT id AS user_id, password_hash FROM users WHERE email = $1";
        pg!(&self.pool, opt, "SELECT users", sql, email)
    }

    async fn create_user(
        &self,
        id: i64,
        email: &str,
        password_hash: &str,
    ) -> Result<User, RepoError> {
        let sql = "INSERT INTO users (id, email, password_hash) VALUES ($1, $2, $3) RETURNING *";
        pg!(
            &self.pool,
            one,
            "INSERT users",
            sql,
            id,
            email,
            password_hash
        )
    }

    async fn set_password_hash(&self, user_id: i64, password_hash: &str) -> Result<(), RepoError> {
        let sql = "UPDATE users SET password_hash = $2 WHERE id = $1";
        pg!(
            &self.pool,
            exec,
            "UPDATE users",
            sql,
            user_id,
            password_hash
        )?;
        Ok(())
    }

    async fn find_password_hash(&self, user_id: i64) -> Result<Option<String>, RepoError> {
        let sql = "SELECT password_hash FROM users WHERE id = $1";
        let hash: Option<Option<String>> =
            pg!(&self.pool, scalar_opt, "SELECT users", sql, user_id)?;
        Ok(hash.flatten())
    }

    async fn list_active_devices(&self, user_id: i64) -> Result<Vec<DeviceRecord>, RepoError> {
        let sql = "SELECT id, name, platform, created_at, last_seen_at FROM devices \
             WHERE user_id = $1 AND revoked_at IS NULL \
             ORDER BY last_seen_at DESC";
        pg!(&self.pool, all, "SELECT devices", sql, user_id)
    }

    async fn revoke_user_device(&self, user_id: i64, device_id: i64) -> Result<bool, RepoError> {
        let sql = "UPDATE devices SET revoked_at = now(), push_token = NULL \
             WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL";
        let done = pg!(&self.pool, exec, "UPDATE devices", sql, device_id, user_id)?;
        Ok(done.rows_affected() == 1)
    }

    async fn revoke_other_devices(&self, user_id: i64, keep: i64) -> Result<Vec<i64>, RepoError> {
        let sql = "UPDATE devices SET revoked_at = now(), push_token = NULL \
             WHERE user_id = $1 AND id <> $2 AND revoked_at IS NULL RETURNING id";
        pg!(&self.pool, scalar_all, "UPDATE devices", sql, user_id, keep)
    }

    async fn find_account(&self, user_id: i64) -> Result<Option<Account>, RepoError> {
        let sql = "SELECT email, email_verified_at IS NOT NULL AS email_verified, \
                    password_hash IS NOT NULL AS has_password, \
                    ARRAY(SELECT provider FROM oauth_identities o \
                          WHERE o.user_id = users.id ORDER BY provider) AS providers \
             FROM users WHERE id = $1";
        pg!(&self.pool, opt, "SELECT users", sql, user_id)
    }

    async fn store_code(
        &self,
        user_id: i64,
        purpose: CodePurpose,
        code_hash: &[u8],
        expires_at: DateTime<Utc>,
    ) -> Result<(), RepoError> {
        let sql = "INSERT INTO email_codes (user_id, purpose, code_hash, expires_at) \
             VALUES ($1, $2, $3, $4) \
             ON CONFLICT (user_id, purpose) DO UPDATE SET \
               code_hash = EXCLUDED.code_hash, expires_at = EXCLUDED.expires_at, \
               attempts = 0, created_at = now()";
        pg!(
            &self.pool,
            exec,
            "INSERT email_codes",
            sql,
            user_id,
            purpose.as_str(),
            code_hash,
            expires_at
        )?;
        Ok(())
    }

    #[tracing::instrument(name = "db UPDATE email_codes", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "UPDATE", db.collection.name = "email_codes"))]
    async fn consume_code(
        &self,
        user_id: i64,
        purpose: CodePurpose,
        code_hash: &[u8],
        max_attempts: i32,
    ) -> Result<bool, RepoError> {
        let mut tx = self.pool.begin().await?;
        let sql = "SELECT code_hash, attempts, expires_at > now() FROM email_codes \
             WHERE user_id = $1 AND purpose = $2 FOR UPDATE";
        let row: Option<(Vec<u8>, i32, bool)> =
            sql!(&mut *tx, opt, sql, user_id, purpose.as_str())?;
        let Some((stored, attempts, live)) = row else {
            return Ok(false);
        };
        let valid = live && attempts < max_attempts && stored == code_hash;
        if valid || !live || attempts + 1 >= max_attempts {
            let sql = "DELETE FROM email_codes WHERE user_id = $1 AND purpose = $2";
            sql!(&mut *tx, exec, sql, user_id, purpose.as_str())?;
        } else {
            let sql = "UPDATE email_codes SET attempts = attempts + 1 \
                 WHERE user_id = $1 AND purpose = $2";
            sql!(&mut *tx, exec, sql, user_id, purpose.as_str())?;
        }
        tx.commit().await?;
        Ok(valid)
    }

    #[tracing::instrument(name = "db UPDATE users", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "UPDATE", db.collection.name = "users"))]
    async fn change_email(
        &self,
        user_id: i64,
        old: Option<&str>,
        email: &str,
        password_hash: &str,
    ) -> Result<bool, RepoError> {
        let mut tx = self.pool.begin().await?;
        let sql = "UPDATE users SET email = $2, email_verified_at = now() \
             WHERE id = $1 AND email IS NOT DISTINCT FROM $3 AND password_hash = $4";
        let result = sql!(&mut *tx, exec, sql, user_id, email, old, password_hash)?;
        if result.rows_affected() != 1 {
            return Ok(false);
        }
        let sql = "DELETE FROM email_codes WHERE user_id = $1";
        sql!(&mut *tx, exec, sql, user_id)?;
        tx.commit().await?;
        Ok(true)
    }

    async fn mark_email_verified(&self, user_id: i64) -> Result<(), RepoError> {
        let sql =
            "UPDATE users SET email_verified_at = COALESCE(email_verified_at, now()) WHERE id = $1";
        pg!(&self.pool, exec, "UPDATE users", sql, user_id)?;
        Ok(())
    }

    #[tracing::instrument(name = "db UPDATE users", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "UPDATE", db.collection.name = "users"))]
    async fn reset_password(
        &self,
        user_id: i64,
        email: &str,
        password_hash: &str,
    ) -> Result<Option<Vec<i64>>, RepoError> {
        let mut tx = self.pool.begin().await?;
        let sql = "UPDATE users SET password_hash = $2, \
               email_verified_at = COALESCE(email_verified_at, now()) WHERE id = $1 AND email = $3";
        let result = sql!(&mut *tx, exec, sql, user_id, password_hash, email)?;
        if result.rows_affected() == 0 {
            return Ok(None);
        }
        let sql = "UPDATE devices SET revoked_at = now(), push_token = NULL \
             WHERE user_id = $1 AND revoked_at IS NULL RETURNING id";
        let revoked: Vec<i64> = sql!(&mut *tx, scalar_all, sql, user_id)?;
        tx.commit().await?;
        Ok(Some(revoked))
    }

    async fn create_device(
        &self,
        id: i64,
        user_id: i64,
        device: &NewDevice,
    ) -> Result<(), RepoError> {
        let sql = "INSERT INTO devices (id, user_id, name, platform) VALUES ($1, $2, $3, $4)";
        pg!(
            &self.pool,
            exec,
            "INSERT devices",
            sql,
            id,
            user_id,
            &device.name,
            &device.platform
        )?;
        Ok(())
    }

    async fn insert_refresh_token(
        &self,
        id: i64,
        device_id: i64,
        hash: &[u8],
        expires_at: DateTime<Utc>,
    ) -> Result<(), RepoError> {
        let sql = "INSERT INTO refresh_tokens (id, device_id, token_hash, expires_at) VALUES ($1, $2, $3, $4)";
        pg!(
            &self.pool,
            exec,
            "INSERT refresh_tokens",
            sql,
            id,
            device_id,
            hash,
            expires_at
        )?;
        Ok(())
    }

    async fn find_refresh_token(
        &self,
        hash: &[u8],
    ) -> Result<Option<RefreshTokenRecord>, RepoError> {
        let sql = "SELECT rt.id, rt.device_id, d.user_id, rt.expires_at, rt.used_at,
                    d.revoked_at AS device_revoked_at
             FROM refresh_tokens rt JOIN devices d ON d.id = rt.device_id
             WHERE rt.token_hash = $1";
        pg!(&self.pool, opt, "SELECT refresh_tokens", sql, hash)
    }

    #[tracing::instrument(name = "db UPDATE refresh_tokens", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "UPDATE", db.collection.name = "refresh_tokens"))]
    async fn rotate_refresh_token(
        &self,
        old_id: i64,
        new_id: i64,
        device_id: i64,
        new_hash: &[u8],
        expires_at: DateTime<Utc>,
    ) -> Result<bool, RepoError> {
        let mut tx = self.pool.begin().await?;
        let sql = "UPDATE refresh_tokens SET used_at = now() WHERE id = $1 AND used_at IS NULL";
        let used = sql!(&mut *tx, exec, sql, old_id)?;
        if used.rows_affected() == 0 {
            return Ok(false);
        }
        let sql = "INSERT INTO refresh_tokens (id, device_id, token_hash, expires_at) VALUES ($1, $2, $3, $4)";
        sql!(&mut *tx, exec, sql, new_id, device_id, new_hash, expires_at)?;
        let sql = "UPDATE devices SET last_seen_at = now() WHERE id = $1";
        sql!(&mut *tx, exec, sql, device_id)?;
        tx.commit().await?;
        Ok(true)
    }

    async fn revoke_device(&self, device_id: i64) -> Result<(), RepoError> {
        let sql = "UPDATE devices SET revoked_at = now(), push_token = NULL WHERE id = $1 AND revoked_at IS NULL";
        pg!(&self.pool, exec, "UPDATE devices", sql, device_id)?;
        Ok(())
    }

    async fn is_device_revoked(&self, device_id: i64) -> Result<bool, RepoError> {
        let sql = "SELECT revoked_at IS NOT NULL FROM devices WHERE id = $1";
        let revoked: Option<bool> = pg!(&self.pool, scalar_opt, "SELECT devices", sql, device_id)?;
        Ok(revoked.unwrap_or(true))
    }
}
