use async_trait::async_trait;
use chrono::{DateTime, Utc};
use sqlx::PgPool;

use crate::common::error::RepoError;

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct PendingState {
    pub provider: String,
    pub redirect_uri: String,
    pub app_challenge: String,
    pub provider_verifier: String,
}

pub struct NewState<'a> {
    pub state_hash: &'a [u8],
    pub provider: &'a str,
    pub redirect_uri: &'a str,
    pub app_challenge: &'a str,
    pub provider_verifier: &'a str,
    pub expires_at: DateTime<Utc>,
}

#[async_trait]
pub trait OAuthRepo: Send + Sync {
    async fn save_state(&self, state: NewState<'_>) -> Result<(), RepoError>;
    async fn take_state(&self, state_hash: &[u8]) -> Result<Option<PendingState>, RepoError>;
    async fn find_identity(&self, provider: &str, subject: &str) -> Result<Option<i64>, RepoError>;
    async fn find_by_email(&self, email: &str) -> Result<Option<(i64, bool)>, RepoError>;
    async fn link_identity(
        &self,
        user_id: i64,
        provider: &str,
        subject: &str,
    ) -> Result<(), RepoError>;
    async fn create_user(
        &self,
        id: i64,
        email: &str,
        provider: &str,
        subject: &str,
    ) -> Result<(), RepoError>;
    async fn save_login_code(
        &self,
        code_hash: &[u8],
        user_id: i64,
        app_challenge: &str,
        expires_at: DateTime<Utc>,
    ) -> Result<(), RepoError>;
    async fn take_login_code(&self, code_hash: &[u8]) -> Result<Option<(i64, String)>, RepoError>;
}

pub struct PgOAuthRepo {
    pool: PgPool,
}

impl PgOAuthRepo {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

#[async_trait]
impl OAuthRepo for PgOAuthRepo {
    #[tracing::instrument(name = "db INSERT oauth_states", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "INSERT", db.collection.name = "oauth_states"))]
    async fn save_state(&self, s: NewState<'_>) -> Result<(), RepoError> {
        sqlx::query("DELETE FROM oauth_states WHERE expires_at < now()")
            .execute(&self.pool)
            .await?;
        sqlx::query(
            "INSERT INTO oauth_states \
             (state_hash, provider, redirect_uri, app_challenge, provider_verifier, expires_at) \
             VALUES ($1, $2, $3, $4, $5, $6)",
        )
        .bind(s.state_hash)
        .bind(s.provider)
        .bind(s.redirect_uri)
        .bind(s.app_challenge)
        .bind(s.provider_verifier)
        .bind(s.expires_at)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    #[tracing::instrument(name = "db DELETE oauth_states", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "DELETE", db.collection.name = "oauth_states"))]
    async fn take_state(&self, state_hash: &[u8]) -> Result<Option<PendingState>, RepoError> {
        Ok(sqlx::query_as(
            "DELETE FROM oauth_states WHERE state_hash = $1 AND expires_at > now() \
             RETURNING provider, redirect_uri, app_challenge, provider_verifier",
        )
        .bind(state_hash)
        .fetch_optional(&self.pool)
        .await?)
    }

    #[tracing::instrument(name = "db SELECT oauth_identities", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "SELECT", db.collection.name = "oauth_identities"))]
    async fn find_identity(&self, provider: &str, subject: &str) -> Result<Option<i64>, RepoError> {
        Ok(sqlx::query_scalar(
            "SELECT user_id FROM oauth_identities WHERE provider = $1 AND subject = $2",
        )
        .bind(provider)
        .bind(subject)
        .fetch_optional(&self.pool)
        .await?)
    }

    #[tracing::instrument(name = "db SELECT users", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "SELECT", db.collection.name = "users"))]
    async fn find_by_email(&self, email: &str) -> Result<Option<(i64, bool)>, RepoError> {
        Ok(
            sqlx::query_as("SELECT id, email_verified_at IS NOT NULL FROM users WHERE email = $1")
                .bind(email)
                .fetch_optional(&self.pool)
                .await?,
        )
    }

    #[tracing::instrument(name = "db INSERT oauth_identities", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "INSERT", db.collection.name = "oauth_identities"))]
    async fn link_identity(
        &self,
        user_id: i64,
        provider: &str,
        subject: &str,
    ) -> Result<(), RepoError> {
        sqlx::query(
            "INSERT INTO oauth_identities (provider, subject, user_id) VALUES ($1, $2, $3)",
        )
        .bind(provider)
        .bind(subject)
        .bind(user_id)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    #[tracing::instrument(name = "db INSERT users", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "INSERT", db.collection.name = "users"))]
    async fn create_user(
        &self,
        id: i64,
        email: &str,
        provider: &str,
        subject: &str,
    ) -> Result<(), RepoError> {
        let mut tx = self.pool.begin().await?;
        sqlx::query("INSERT INTO users (id, email, email_verified_at) VALUES ($1, $2, now())")
            .bind(id)
            .bind(email)
            .execute(&mut *tx)
            .await?;
        sqlx::query(
            "INSERT INTO oauth_identities (provider, subject, user_id) VALUES ($1, $2, $3)",
        )
        .bind(provider)
        .bind(subject)
        .bind(id)
        .execute(&mut *tx)
        .await?;
        tx.commit().await?;
        Ok(())
    }

    #[tracing::instrument(name = "db INSERT oauth_login_codes", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "INSERT", db.collection.name = "oauth_login_codes"))]
    async fn save_login_code(
        &self,
        code_hash: &[u8],
        user_id: i64,
        app_challenge: &str,
        expires_at: DateTime<Utc>,
    ) -> Result<(), RepoError> {
        sqlx::query("DELETE FROM oauth_login_codes WHERE expires_at < now()")
            .execute(&self.pool)
            .await?;
        sqlx::query(
            "INSERT INTO oauth_login_codes (code_hash, user_id, app_challenge, expires_at) \
             VALUES ($1, $2, $3, $4)",
        )
        .bind(code_hash)
        .bind(user_id)
        .bind(app_challenge)
        .bind(expires_at)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    #[tracing::instrument(name = "db DELETE oauth_login_codes", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "DELETE", db.collection.name = "oauth_login_codes"))]
    async fn take_login_code(&self, code_hash: &[u8]) -> Result<Option<(i64, String)>, RepoError> {
        Ok(sqlx::query_as(
            "DELETE FROM oauth_login_codes WHERE code_hash = $1 AND expires_at > now() \
             RETURNING user_id, app_challenge",
        )
        .bind(code_hash)
        .fetch_optional(&self.pool)
        .await?)
    }
}
