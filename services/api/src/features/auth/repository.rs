use async_trait::async_trait;
use chrono::{DateTime, Utc};
use sqlx::PgPool;

use super::models::{
    Account, CodePurpose, Credentials, DeviceRecord, NewDevice, RefreshTokenRecord,
};
use crate::common::error::RepoError;
use crate::features::users::models::User;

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

pub struct PgAuthRepo {
    pool: PgPool,
}

impl PgAuthRepo {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

#[async_trait]
impl AuthRepo for PgAuthRepo {
    #[tracing::instrument(name = "db SELECT users", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "SELECT", db.collection.name = "users"))]
    async fn find_credentials(&self, email: &str) -> Result<Option<Credentials>, RepoError> {
        Ok(
            sqlx::query_as("SELECT id AS user_id, password_hash FROM users WHERE email = $1")
                .bind(email)
                .fetch_optional(&self.pool)
                .await?,
        )
    }

    #[tracing::instrument(name = "db INSERT users", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "INSERT", db.collection.name = "users"))]
    async fn create_user(
        &self,
        id: i64,
        email: &str,
        password_hash: &str,
    ) -> Result<User, RepoError> {
        Ok(sqlx::query_as(
            "INSERT INTO users (id, email, password_hash) VALUES ($1, $2, $3) RETURNING *",
        )
        .bind(id)
        .bind(email)
        .bind(password_hash)
        .fetch_one(&self.pool)
        .await?)
    }

    #[tracing::instrument(name = "db UPDATE users", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "UPDATE", db.collection.name = "users"))]
    async fn set_password_hash(&self, user_id: i64, password_hash: &str) -> Result<(), RepoError> {
        sqlx::query("UPDATE users SET password_hash = $2 WHERE id = $1")
            .bind(user_id)
            .bind(password_hash)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    #[tracing::instrument(name = "db SELECT users", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "SELECT", db.collection.name = "users"))]
    async fn find_password_hash(&self, user_id: i64) -> Result<Option<String>, RepoError> {
        let hash: Option<Option<String>> =
            sqlx::query_scalar("SELECT password_hash FROM users WHERE id = $1")
                .bind(user_id)
                .fetch_optional(&self.pool)
                .await?;
        Ok(hash.flatten())
    }

    #[tracing::instrument(name = "db SELECT devices", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "SELECT", db.collection.name = "devices"))]
    async fn list_active_devices(&self, user_id: i64) -> Result<Vec<DeviceRecord>, RepoError> {
        Ok(sqlx::query_as(
            "SELECT id, name, platform, created_at, last_seen_at FROM devices \
             WHERE user_id = $1 AND revoked_at IS NULL \
             ORDER BY last_seen_at DESC",
        )
        .bind(user_id)
        .fetch_all(&self.pool)
        .await?)
    }

    #[tracing::instrument(name = "db UPDATE devices", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "UPDATE", db.collection.name = "devices"))]
    async fn revoke_user_device(&self, user_id: i64, device_id: i64) -> Result<bool, RepoError> {
        let done = sqlx::query(
            "UPDATE devices SET revoked_at = now() \
             WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL",
        )
        .bind(device_id)
        .bind(user_id)
        .execute(&self.pool)
        .await?;
        Ok(done.rows_affected() == 1)
    }

    #[tracing::instrument(name = "db UPDATE devices", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "UPDATE", db.collection.name = "devices"))]
    async fn revoke_other_devices(&self, user_id: i64, keep: i64) -> Result<Vec<i64>, RepoError> {
        Ok(sqlx::query_scalar(
            "UPDATE devices SET revoked_at = now() \
             WHERE user_id = $1 AND id <> $2 AND revoked_at IS NULL RETURNING id",
        )
        .bind(user_id)
        .bind(keep)
        .fetch_all(&self.pool)
        .await?)
    }

    #[tracing::instrument(name = "db SELECT users", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "SELECT", db.collection.name = "users"))]
    async fn find_account(&self, user_id: i64) -> Result<Option<Account>, RepoError> {
        Ok(sqlx::query_as(
            "SELECT email, email_verified_at IS NOT NULL AS email_verified, \
                    password_hash IS NOT NULL AS has_password \
             FROM users WHERE id = $1",
        )
        .bind(user_id)
        .fetch_optional(&self.pool)
        .await?)
    }

    #[tracing::instrument(name = "db INSERT email_codes", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "INSERT", db.collection.name = "email_codes"))]
    async fn store_code(
        &self,
        user_id: i64,
        purpose: CodePurpose,
        code_hash: &[u8],
        expires_at: DateTime<Utc>,
    ) -> Result<(), RepoError> {
        sqlx::query(
            "INSERT INTO email_codes (user_id, purpose, code_hash, expires_at) \
             VALUES ($1, $2, $3, $4) \
             ON CONFLICT (user_id, purpose) DO UPDATE SET \
               code_hash = EXCLUDED.code_hash, expires_at = EXCLUDED.expires_at, \
               attempts = 0, created_at = now()",
        )
        .bind(user_id)
        .bind(purpose.as_str())
        .bind(code_hash)
        .bind(expires_at)
        .execute(&self.pool)
        .await?;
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
        let row: Option<(Vec<u8>, i32, bool)> = sqlx::query_as(
            "SELECT code_hash, attempts, expires_at > now() FROM email_codes \
             WHERE user_id = $1 AND purpose = $2 FOR UPDATE",
        )
        .bind(user_id)
        .bind(purpose.as_str())
        .fetch_optional(&mut *tx)
        .await?;
        let Some((stored, attempts, live)) = row else {
            return Ok(false);
        };
        let valid = live && attempts < max_attempts && stored == code_hash;
        if valid || !live || attempts + 1 >= max_attempts {
            sqlx::query("DELETE FROM email_codes WHERE user_id = $1 AND purpose = $2")
                .bind(user_id)
                .bind(purpose.as_str())
                .execute(&mut *tx)
                .await?;
        } else {
            sqlx::query(
                "UPDATE email_codes SET attempts = attempts + 1 \
                 WHERE user_id = $1 AND purpose = $2",
            )
            .bind(user_id)
            .bind(purpose.as_str())
            .execute(&mut *tx)
            .await?;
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
        let result = sqlx::query(
            "UPDATE users SET email = $2, email_verified_at = now()
             WHERE id = $1 AND email IS NOT DISTINCT FROM $3 AND password_hash = $4",
        )
        .bind(user_id)
        .bind(email)
        .bind(old)
        .bind(password_hash)
        .execute(&mut *tx)
        .await?;
        if result.rows_affected() != 1 {
            return Ok(false);
        }
        sqlx::query("DELETE FROM email_codes WHERE user_id = $1")
            .bind(user_id)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(true)
    }

    async fn mark_email_verified(&self, user_id: i64) -> Result<(), RepoError> {
        sqlx::query(
            "UPDATE users SET email_verified_at = COALESCE(email_verified_at, now()) WHERE id = $1",
        )
        .bind(user_id)
        .execute(&self.pool)
        .await?;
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
        let result = sqlx::query(
            "UPDATE users SET password_hash = $2, \
               email_verified_at = COALESCE(email_verified_at, now()) WHERE id = $1 AND email = $3",
        )
        .bind(user_id)
        .bind(password_hash)
        .bind(email)
        .execute(&mut *tx)
        .await?;
        if result.rows_affected() == 0 {
            return Ok(None);
        }
        let revoked: Vec<i64> = sqlx::query_scalar(
            "UPDATE devices SET revoked_at = now() \
             WHERE user_id = $1 AND revoked_at IS NULL RETURNING id",
        )
        .bind(user_id)
        .fetch_all(&mut *tx)
        .await?;
        tx.commit().await?;
        Ok(Some(revoked))
    }

    #[tracing::instrument(name = "db INSERT devices", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "INSERT", db.collection.name = "devices"))]
    async fn create_device(
        &self,
        id: i64,
        user_id: i64,
        device: &NewDevice,
    ) -> Result<(), RepoError> {
        sqlx::query("INSERT INTO devices (id, user_id, name, platform) VALUES ($1, $2, $3, $4)")
            .bind(id)
            .bind(user_id)
            .bind(&device.name)
            .bind(&device.platform)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    #[tracing::instrument(name = "db INSERT refresh_tokens", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "INSERT", db.collection.name = "refresh_tokens"))]
    async fn insert_refresh_token(
        &self,
        id: i64,
        device_id: i64,
        hash: &[u8],
        expires_at: DateTime<Utc>,
    ) -> Result<(), RepoError> {
        sqlx::query(
            "INSERT INTO refresh_tokens (id, device_id, token_hash, expires_at) VALUES ($1, $2, $3, $4)",
        )
        .bind(id)
        .bind(device_id)
        .bind(hash)
        .bind(expires_at)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    #[tracing::instrument(name = "db SELECT refresh_tokens", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "SELECT", db.collection.name = "refresh_tokens"))]
    async fn find_refresh_token(
        &self,
        hash: &[u8],
    ) -> Result<Option<RefreshTokenRecord>, RepoError> {
        Ok(sqlx::query_as(
            "SELECT rt.id, rt.device_id, d.user_id, rt.expires_at, rt.used_at,
                    d.revoked_at AS device_revoked_at
             FROM refresh_tokens rt JOIN devices d ON d.id = rt.device_id
             WHERE rt.token_hash = $1",
        )
        .bind(hash)
        .fetch_optional(&self.pool)
        .await?)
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
        let used = sqlx::query(
            "UPDATE refresh_tokens SET used_at = now() WHERE id = $1 AND used_at IS NULL",
        )
        .bind(old_id)
        .execute(&mut *tx)
        .await?;
        if used.rows_affected() == 0 {
            return Ok(false);
        }
        sqlx::query(
            "INSERT INTO refresh_tokens (id, device_id, token_hash, expires_at) VALUES ($1, $2, $3, $4)",
        )
        .bind(new_id)
        .bind(device_id)
        .bind(new_hash)
        .bind(expires_at)
        .execute(&mut *tx)
        .await?;
        sqlx::query("UPDATE devices SET last_seen_at = now() WHERE id = $1")
            .bind(device_id)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(true)
    }

    #[tracing::instrument(name = "db UPDATE devices", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "UPDATE", db.collection.name = "devices"))]
    async fn revoke_device(&self, device_id: i64) -> Result<(), RepoError> {
        sqlx::query("UPDATE devices SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL")
            .bind(device_id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    #[tracing::instrument(name = "db SELECT devices", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "SELECT", db.collection.name = "devices"))]
    async fn is_device_revoked(&self, device_id: i64) -> Result<bool, RepoError> {
        let revoked: Option<bool> =
            sqlx::query_scalar("SELECT revoked_at IS NOT NULL FROM devices WHERE id = $1")
                .bind(device_id)
                .fetch_optional(&self.pool)
                .await?;
        Ok(revoked.unwrap_or(true))
    }
}
