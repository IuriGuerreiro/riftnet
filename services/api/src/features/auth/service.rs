use std::sync::Arc;

use chrono::{Duration, Utc};
use common::snowflake::Snowflake;
use rand::Rng;
use sha2::{Digest, Sha256};

use super::metrics;
use super::models::{Account, CodePurpose, DeviceRecord, NewDevice};
use super::passwords::{PasswordError, Passwords, Verdict};
use super::repository::AuthRepo;
use super::tokens::{REFRESH_TTL_DAYS, TokenService, hash_refresh_token};
use crate::common::error::{ApiError, RepoError};
use crate::common::events::EventBus;
use crate::common::mailer::{Email, Mailer};
use crate::features::users::models::User;
use crate::features::users::repository::UserRepo;

pub struct Session {
    pub access_token: String,
    pub access_expires_at: i64,
    pub refresh_token: String,
    pub user: User,
}

pub struct AuthService {
    passwords: Arc<Passwords>,
    users: Arc<dyn UserRepo>,
    repo: Arc<dyn AuthRepo>,
    tokens: Arc<TokenService>,
    ids: Arc<Snowflake>,
    events: Arc<dyn EventBus>,
    mailer: Arc<dyn Mailer>,
}

impl AuthService {
    pub fn new(
        passwords: Arc<Passwords>,
        users: Arc<dyn UserRepo>,
        repo: Arc<dyn AuthRepo>,
        tokens: Arc<TokenService>,
        ids: Arc<Snowflake>,
        events: Arc<dyn EventBus>,
        mailer: Arc<dyn Mailer>,
    ) -> Self {
        Self {
            passwords,
            users,
            repo,
            tokens,
            ids,
            events,
            mailer,
        }
    }

    #[tracing::instrument(name = "auth.register", skip_all, fields(user.id = tracing::field::Empty, device.id = tracing::field::Empty, outcome = tracing::field::Empty))]
    pub async fn register(
        &self,
        email: &str,
        password: &str,
        device: NewDevice,
    ) -> Result<Session, ApiError> {
        let started = std::time::Instant::now();
        let result = self.register_inner(email, password, device).await;
        metrics::duration("register", started.elapsed());
        let outcome = match &result {
            Ok(_) => "ok",
            Err(ApiError::TooManyRequests) => "overloaded",
            Err(ApiError::BadRequest { .. } | ApiError::Conflict { .. }) => "rejected",
            Err(_) => "error",
        };
        tracing::Span::current().record("outcome", outcome);
        metrics::registration(outcome);
        result
    }

    async fn register_inner(
        &self,
        email: &str,
        password: &str,
        device: NewDevice,
    ) -> Result<Session, ApiError> {
        let email = validate_email(email)?;
        validate_password(password)?;
        let device = validate_device(device)?;

        let hash = self
            .passwords
            .hash(password)
            .await
            .map_err(password_error)?;
        let user = self
            .repo
            .create_user(self.next_id(), &email, &hash)
            .await
            .map_err(|e| match e {
                RepoError::Conflict => email_taken(),
                other => other.into(),
            })?;
        if let Err(err) = self
            .send_code(user.id, &email, CodePurpose::VerifyEmail, "")
            .await
        {
            tracing::warn!(error = %err, "verification code not sent after register");
        }
        self.start_session(user, device).await
    }

    #[tracing::instrument(name = "auth.login", skip_all, fields(user.id = tracing::field::Empty, device.id = tracing::field::Empty, outcome = tracing::field::Empty))]
    pub async fn login(
        &self,
        email: &str,
        password: &str,
        device: NewDevice,
    ) -> Result<Session, ApiError> {
        let started = std::time::Instant::now();
        let result = self.login_inner(email, password, device).await;
        metrics::duration("login", started.elapsed());
        let outcome = match &result {
            Ok(_) => "ok",
            Err(ApiError::TooManyRequests) => "overloaded",
            Err(ApiError::Unauthorized(_) | ApiError::BadRequest { .. }) => "failed",
            Err(_) => "error",
        };
        tracing::Span::current().record("outcome", outcome);
        metrics::login(outcome);
        result
    }

    async fn login_inner(
        &self,
        email: &str,
        password: &str,
        device: NewDevice,
    ) -> Result<Session, ApiError> {
        let email = validate_email(email)?;
        let device = validate_device(device)?;

        let credentials = self.repo.find_credentials(&email).await?;
        let stored = credentials
            .as_ref()
            .and_then(|c| c.password_hash.as_deref());
        let verdict = self
            .passwords
            .verify(password, stored)
            .await
            .map_err(password_error)?;
        let (Verdict::Valid { needs_rehash }, Some(credentials)) = (verdict, credentials) else {
            return Err(ApiError::Unauthorized("invalid_credentials"));
        };
        if needs_rehash {
            self.upgrade_hash(credentials.user_id, password).await;
        }

        let user = self
            .users
            .find_by_id(credentials.user_id)
            .await?
            .ok_or(ApiError::Unauthorized("invalid_credentials"))?;
        self.start_session(user, device).await
    }

    #[tracing::instrument(name = "auth.refresh", skip_all, fields(user.id = tracing::field::Empty, device.id = tracing::field::Empty, outcome = tracing::field::Empty))]
    pub async fn refresh(&self, refresh_token: &str) -> Result<Session, ApiError> {
        let result = self.refresh_inner(refresh_token).await;
        let outcome = refresh_outcome(&result);
        tracing::Span::current().record("outcome", outcome);
        metrics::refresh(outcome);
        result
    }

    async fn refresh_inner(&self, refresh_token: &str) -> Result<Session, ApiError> {
        let hash = hash_refresh_token(refresh_token);
        let record = self
            .repo
            .find_refresh_token(&hash)
            .await?
            .ok_or(ApiError::Unauthorized("invalid_refresh_token"))?;

        let span = tracing::Span::current();
        span.record("user.id", record.user_id);
        span.record("device.id", record.device_id);
        if record.device_revoked_at.is_some() {
            return Err(ApiError::Unauthorized("session_revoked"));
        }
        if let Some(used_at) = record.used_at {
            if Utc::now() - used_at <= Duration::seconds(REUSE_GRACE_SECS) {
                return Err(superseded());
            }
            self.revoke(record.device_id).await?;
            tracing::warn!(
                device_id = record.device_id,
                "refresh token reuse, device revoked"
            );
            return Err(ApiError::Unauthorized("refresh_token_reused"));
        }
        if record.expires_at <= Utc::now() {
            return Err(ApiError::Unauthorized("refresh_token_expired"));
        }

        let (new_token, new_hash) = self.tokens.new_refresh_token();
        let rotated = self
            .repo
            .rotate_refresh_token(
                record.id,
                self.next_id(),
                record.device_id,
                &new_hash,
                Utc::now() + Duration::days(REFRESH_TTL_DAYS),
            )
            .await?;
        if !rotated {
            return Err(superseded());
        }

        let user = self
            .users
            .find_by_id(record.user_id)
            .await?
            .ok_or(ApiError::NotFound)?;
        let (access_token, access_expires_at) =
            self.tokens
                .issue_access(user.id, record.device_id, Utc::now().timestamp());
        Ok(Session {
            access_token,
            access_expires_at,
            refresh_token: new_token,
            user,
        })
    }

    #[tracing::instrument(name = "auth.change_password", skip_all, fields(user.id = user_id, outcome = tracing::field::Empty))]
    pub async fn change_password(
        &self,
        user_id: i64,
        device_id: i64,
        current: &str,
        new: &str,
    ) -> Result<(), ApiError> {
        validate_password(new)?;
        let stored = self.repo.find_password_hash(user_id).await?;
        let verdict = self
            .passwords
            .verify(current, stored.as_deref())
            .await
            .map_err(password_error)?;
        if verdict == Verdict::Invalid {
            tracing::Span::current().record("outcome", "wrong_password");
            return Err(wrong_password());
        }
        let hash = self.passwords.hash(new).await.map_err(password_error)?;
        self.repo.set_password_hash(user_id, &hash).await?;
        let revoked = self.repo.revoke_other_devices(user_id, device_id).await?;
        self.announce_revoked(&revoked).await;
        tracing::Span::current().record("outcome", "ok");
        Ok(())
    }

    pub async fn account(&self, user_id: i64) -> Result<Account, ApiError> {
        self.repo
            .find_account(user_id)
            .await?
            .ok_or(ApiError::NotFound)
    }

    pub async fn send_email_change(
        &self,
        user_id: i64,
        device_id: i64,
        email: &str,
        current: &str,
    ) -> Result<(), ApiError> {
        let email = validate_email(email)?;
        let stored = self.repo.find_password_hash(user_id).await?;
        if self
            .passwords
            .verify(current, stored.as_deref())
            .await
            .map_err(password_error)?
            == Verdict::Invalid
        {
            return Err(wrong_password());
        }
        let hash = stored.ok_or_else(wrong_password)?;
        let old = self.account(user_id).await?.email;
        if old.as_deref() == Some(&email) {
            return Err(ApiError::bad_request(
                "same_email",
                "Enter a different email address.",
            ));
        }
        if self.repo.find_credentials(&email).await?.is_some() {
            return Err(email_taken());
        }
        let context = change_context(device_id, old.as_deref(), &email, &hash);
        self.send_code(user_id, &email, CodePurpose::ChangeEmail, &context)
            .await
    }

    pub async fn change_email(
        &self,
        user_id: i64,
        device_id: i64,
        email: &str,
        code: &str,
    ) -> Result<(), ApiError> {
        let email = validate_email(email)?;
        let old = self.account(user_id).await?.email;
        let hash = self
            .repo
            .find_password_hash(user_id)
            .await?
            .ok_or_else(invalid_code)?;
        let context = change_context(device_id, old.as_deref(), &email, &hash);
        if !self
            .check_code(user_id, CodePurpose::ChangeEmail, code, &context)
            .await?
        {
            return Err(invalid_code());
        }
        match self
            .repo
            .change_email(user_id, old.as_deref(), &email, &hash)
            .await
        {
            Ok(true) => Ok(()),
            Ok(false) => Err(invalid_code()),
            Err(RepoError::Conflict) => Err(email_taken()),
            Err(err) => Err(err.into()),
        }
    }

    #[tracing::instrument(name = "auth.send_verification", skip_all, fields(user.id = user_id))]
    pub async fn send_verification(&self, user_id: i64) -> Result<(), ApiError> {
        let account = self.account(user_id).await?;
        if account.email_verified {
            return Err(ApiError::conflict(
                "already_verified",
                "your email is already verified",
            ));
        }
        let email = account
            .email
            .ok_or_else(|| ApiError::bad_request("no_email", "this account has no email"))?;
        self.send_code(user_id, &email, CodePurpose::VerifyEmail, "")
            .await
    }

    #[tracing::instrument(name = "auth.verify_email", skip_all, fields(user.id = user_id))]
    pub async fn verify_email(&self, user_id: i64, code: &str) -> Result<(), ApiError> {
        if !self
            .check_code(user_id, CodePurpose::VerifyEmail, code, "")
            .await?
        {
            return Err(invalid_code());
        }
        self.repo.mark_email_verified(user_id).await?;
        Ok(())
    }

    #[tracing::instrument(name = "auth.forgot_password", skip_all)]
    pub async fn forgot_password(&self, email: &str) -> Result<(), ApiError> {
        let email = validate_email(email)?;
        if let Some(c) = self.repo.find_credentials(&email).await? {
            self.send_code(c.user_id, &email, CodePurpose::ResetPassword, &email)
                .await?;
        }
        Ok(())
    }

    #[tracing::instrument(name = "auth.reset_password", skip_all, fields(user.id = tracing::field::Empty))]
    pub async fn reset_password(
        &self,
        email: &str,
        code: &str,
        new_password: &str,
    ) -> Result<(), ApiError> {
        let email = validate_email(email)?;
        validate_password(new_password)?;
        let user_id = self
            .repo
            .find_credentials(&email)
            .await?
            .ok_or_else(invalid_code)?
            .user_id;
        tracing::Span::current().record("user.id", user_id);
        if !self
            .check_code(user_id, CodePurpose::ResetPassword, code, &email)
            .await?
        {
            return Err(invalid_code());
        }
        let hash = self
            .passwords
            .hash(new_password)
            .await
            .map_err(password_error)?;
        let revoked = self
            .repo
            .reset_password(user_id, &email, &hash)
            .await?
            .ok_or_else(invalid_code)?;
        self.announce_revoked(&revoked).await;
        Ok(())
    }

    async fn send_code(
        &self,
        user_id: i64,
        email: &str,
        purpose: CodePurpose,
        context: &str,
    ) -> Result<(), ApiError> {
        let code = format!("{:06}", rand::rngs::OsRng.gen_range(0..1_000_000));
        self.repo
            .store_code(
                user_id,
                purpose,
                &hash_code(user_id, purpose, &code, context),
                Utc::now() + Duration::minutes(CODE_TTL_MINUTES),
            )
            .await?;
        let email = code_email(email, purpose, &code);
        let mailer = self.mailer.clone();
        tokio::spawn(async move {
            if let Err(err) = mailer.send(email).await {
                tracing::error!(error = %err, "email send failed");
            }
        });
        Ok(())
    }

    async fn check_code(
        &self,
        user_id: i64,
        purpose: CodePurpose,
        code: &str,
        context: &str,
    ) -> Result<bool, ApiError> {
        let code = code.trim();
        if code.len() != 6 || !code.bytes().all(|b| b.is_ascii_digit()) {
            return Ok(false);
        }
        Ok(self
            .repo
            .consume_code(
                user_id,
                purpose,
                &hash_code(user_id, purpose, code, context),
                CODE_MAX_ATTEMPTS,
            )
            .await?)
    }

    pub async fn sessions(&self, user_id: i64) -> Result<Vec<DeviceRecord>, ApiError> {
        Ok(self.repo.list_active_devices(user_id).await?)
    }

    #[tracing::instrument(name = "auth.revoke_session", skip_all, fields(user.id = user_id, device.id = device_id))]
    pub async fn revoke_session(&self, user_id: i64, device_id: i64) -> Result<(), ApiError> {
        if !self.repo.revoke_user_device(user_id, device_id).await? {
            return Err(ApiError::NotFound);
        }
        self.announce_revoked(&[device_id]).await;
        Ok(())
    }

    #[tracing::instrument(name = "auth.revoke_other_sessions", skip_all, fields(user.id = user_id))]
    pub async fn revoke_other_sessions(&self, user_id: i64, keep: i64) -> Result<usize, ApiError> {
        let revoked = self.repo.revoke_other_devices(user_id, keep).await?;
        self.announce_revoked(&revoked).await;
        Ok(revoked.len())
    }

    #[tracing::instrument(name = "auth.logout", skip_all, fields(device.id = device_id))]
    pub async fn logout(&self, device_id: i64) -> Result<(), ApiError> {
        self.revoke(device_id).await
    }

    pub async fn is_device_revoked(&self, device_id: i64) -> Result<bool, ApiError> {
        Ok(self.repo.is_device_revoked(device_id).await?)
    }

    async fn revoke(&self, device_id: i64) -> Result<(), ApiError> {
        self.repo.revoke_device(device_id).await?;
        self.announce_revoked(&[device_id]).await;
        Ok(())
    }

    // WARN: a failed publish is only logged; the socket then lives until its token expires.
    async fn announce_revoked(&self, device_ids: &[i64]) {
        for &device_id in device_ids {
            if let Err(err) = self.events.publish_device_revoked(device_id).await {
                tracing::warn!(error = %err, device.id = device_id, "revoke publish failed");
            }
        }
    }

    async fn upgrade_hash(&self, user_id: i64, password: &str) {
        let result = match self.passwords.hash(password).await {
            Ok(hash) => self
                .repo
                .set_password_hash(user_id, &hash)
                .await
                .map_err(|e| e.to_string()),
            Err(e) => Err(e.to_string()),
        };
        if let Err(error) = result {
            tracing::warn!(user.id = user_id, %error, "password hash upgrade failed");
        }
    }

    async fn start_session(&self, user: User, device: NewDevice) -> Result<Session, ApiError> {
        let device_id = self.next_id();
        let span = tracing::Span::current();
        span.record("user.id", user.id);
        span.record("device.id", device_id);
        self.repo.create_device(device_id, user.id, &device).await?;

        let (refresh_token, hash) = self.tokens.new_refresh_token();
        self.repo
            .insert_refresh_token(
                self.next_id(),
                device_id,
                &hash,
                Utc::now() + Duration::days(REFRESH_TTL_DAYS),
            )
            .await?;

        let (access_token, access_expires_at) =
            self.tokens
                .issue_access(user.id, device_id, Utc::now().timestamp());
        Ok(Session {
            access_token,
            access_expires_at,
            refresh_token,
            user,
        })
    }

    fn next_id(&self) -> i64 {
        self.ids.next_id() as i64
    }
}

const REUSE_GRACE_SECS: i64 = 30;
const CODE_TTL_MINUTES: i64 = 15;
const CODE_MAX_ATTEMPTS: i32 = 5;

fn hash_code(user_id: i64, purpose: CodePurpose, code: &str, context: &str) -> Vec<u8> {
    Sha256::digest(format!("{user_id}:{}:{code}{context}", purpose.as_str())).to_vec()
}

fn code_email(to: &str, purpose: CodePurpose, code: &str) -> Email {
    let (subject, why) = match purpose {
        CodePurpose::VerifyEmail => (
            format!("{code} is your Riftnet verification code"),
            "Enter it in Riftnet to verify your email.\n\nDidn't create a Riftnet account? Ignore this email.",
        ),
        CodePurpose::ChangeEmail => (
            format!("{code} is your Riftnet email change code"),
            "Enter it in Riftnet to use this email for sign-in. If you didn't request this change, ignore this email.",
        ),
        CodePurpose::ResetPassword => (
            format!("{code} is your Riftnet password reset code"),
            "Enter it in Riftnet to pick a new password. This logs you out everywhere.\n\nDidn't ask for this? Ignore this email; your password stays the same.",
        ),
    };
    Email {
        to: to.to_owned(),
        subject,
        text: format!("Your code: {code}\n\nIt expires in {CODE_TTL_MINUTES} minutes. {why}\n"),
    }
}

fn email_taken() -> ApiError {
    ApiError::conflict("email_taken", "That email is already registered.")
}

// A code is valid only on the requesting device, for this address and unchanged credentials.
fn change_context(device_id: i64, old: Option<&str>, email: &str, hash: &str) -> String {
    format!("{device_id}:{old:?}:{email:?}:{hash}")
}

fn invalid_code() -> ApiError {
    ApiError::bad_request("invalid_code", "that code is wrong or expired")
}

fn wrong_password() -> ApiError {
    ApiError::bad_request("wrong_password", "current password is incorrect")
}

fn superseded() -> ApiError {
    ApiError::conflict(
        "refresh_superseded",
        "this refresh token was just rotated by another request; use the newer one",
    )
}

fn refresh_outcome(result: &Result<Session, ApiError>) -> &'static str {
    match result {
        Ok(_) => "ok",
        Err(ApiError::Conflict {
            code: "refresh_superseded",
            ..
        }) => "superseded",
        Err(ApiError::Unauthorized("refresh_token_reused")) => "reused",
        Err(ApiError::Unauthorized("session_revoked")) => "revoked",
        Err(ApiError::Unauthorized("refresh_token_expired")) => "expired",
        Err(ApiError::Unauthorized(_)) => "invalid",
        Err(_) => "error",
    }
}

fn password_error(err: PasswordError) -> ApiError {
    match err {
        PasswordError::Busy => ApiError::TooManyRequests,
        PasswordError::Other(e) => ApiError::Internal(e),
    }
}

fn validate_email(raw: &str) -> Result<String, ApiError> {
    let email = raw.trim().to_lowercase();
    let valid = email.len() <= 254
        && email
            .split_once('@')
            .is_some_and(|(local, domain)| !local.is_empty() && domain.contains('.'));
    if !valid {
        return Err(ApiError::bad_request(
            "invalid_email",
            "that doesn't look like an email",
        ));
    }
    Ok(email)
}

// INVARIANT: same rules as PASSWORD_RULES in client/src/schemas/auth.ts.
fn validate_password(password: &str) -> Result<(), ApiError> {
    let len = password.chars().count();
    let strong = (8..=128).contains(&len)
        && password.chars().any(|c| c.is_ascii_uppercase())
        && password.chars().any(|c| c.is_ascii_lowercase())
        && password.chars().any(|c| c.is_ascii_digit())
        && password.chars().any(|c| !c.is_ascii_alphanumeric());
    if !strong {
        return Err(ApiError::bad_request(
            "weak_password",
            "Use 8+ characters with upper and lower case, a number and a symbol",
        ));
    }
    Ok(())
}

fn validate_device(device: NewDevice) -> Result<NewDevice, ApiError> {
    let name = device.name.trim().chars().take(64).collect::<String>();
    if !matches!(device.platform.as_str(), "desktop" | "web" | "mobile") {
        return Err(ApiError::bad_request(
            "invalid_device",
            "platform must be desktop, web or mobile",
        ));
    }
    Ok(NewDevice {
        name: if name.is_empty() {
            "Unknown device".into()
        } else {
            name
        },
        platform: device.platform,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn refresh_outcomes() {
        assert_eq!(refresh_outcome(&Err(superseded())), "superseded");
        assert_eq!(
            refresh_outcome(&Err(ApiError::Unauthorized("refresh_token_reused"))),
            "reused"
        );
        assert_eq!(
            refresh_outcome(&Err(ApiError::Unauthorized("invalid_refresh_token"))),
            "invalid"
        );
    }

    #[test]
    fn code_hash_binds_user_and_purpose() {
        let a = hash_code(1, CodePurpose::VerifyEmail, "123456", "");
        assert_eq!(a, hash_code(1, CodePurpose::VerifyEmail, "123456", ""));
        assert_ne!(a, hash_code(2, CodePurpose::VerifyEmail, "123456", ""));
        assert_ne!(a, hash_code(1, CodePurpose::ResetPassword, "123456", ""));
    }

    #[test]
    fn email_change_code_requires_the_same_session_and_credentials() {
        let hash = |device, old, new, password| {
            let context = change_context(device, old, new, password);
            hash_code(1, CodePurpose::ChangeEmail, "123456", &context)
        };
        let original = hash(2, Some("old@example.com"), "new@example.com", "first");
        assert_ne!(
            original,
            hash(3, Some("old@example.com"), "new@example.com", "first")
        );
        assert_ne!(original, hash(2, None, "new@example.com", "first"));
        assert_ne!(
            original,
            hash(2, Some("old@example.com"), "other@example.com", "first")
        );
        assert_ne!(
            original,
            hash(2, Some("old@example.com"), "new@example.com", "second")
        );
        assert_ne!(
            hash_code(1, CodePurpose::ResetPassword, "123456", "old@example.com"),
            hash_code(1, CodePurpose::ResetPassword, "123456", "new@example.com")
        );
    }

    #[test]
    fn code_email_has_code_in_subject_and_body() {
        let email = code_email("a@example.com", CodePurpose::ResetPassword, "042137");
        assert!(email.subject.starts_with("042137 "));
        assert!(email.text.contains("042137"));
        assert!(email.text.contains("15 minutes"));
    }

    #[test]
    fn email_rules() {
        assert_eq!(validate_email("  G@Example.COM ").unwrap(), "g@example.com");
        assert!(validate_email("nope").is_err());
        assert!(validate_email("@example.com").is_err());
        assert!(validate_email("a@localhost").is_err());
    }

    #[test]
    fn password_rules() {
        let strong = "Aa1!Aa1!";
        assert!(validate_password(strong).is_ok());
        assert!(validate_password(&strong.replace('!', " ")).is_ok());
        assert!(validate_password(&strong.repeat(16)).is_ok());
        assert!(validate_password(&strong[..7]).is_err());
        assert!(validate_password(&strong.repeat(17)).is_err());
        assert!(validate_password(&strong.to_lowercase()).is_err());
        assert!(validate_password(&strong.to_uppercase()).is_err());
        assert!(validate_password(&strong.replace('1', "b")).is_err());
        assert!(validate_password(&strong.replace('!', "b")).is_err());
    }

    #[test]
    fn device_rules() {
        let ok = validate_device(NewDevice {
            name: "  ".into(),
            platform: "web".into(),
        })
        .unwrap();
        assert_eq!(ok.name, "Unknown device");
        assert!(
            validate_device(NewDevice {
                name: "x".into(),
                platform: "toaster".into()
            })
            .is_err()
        );
    }

    mod revoke {
        use std::sync::Mutex;

        use async_trait::async_trait;
        use bytes::Bytes;
        use chrono::DateTime;
        use ed25519_dalek::SigningKey;
        use futures::stream::BoxStream;

        use super::*;
        use crate::features::auth::models::{Credentials, RefreshTokenRecord};

        struct NoUsers;
        #[async_trait]
        impl UserRepo for NoUsers {
            async fn find_by_id(&self, _: i64) -> Result<Option<User>, RepoError> {
                unimplemented!()
            }
            async fn find_by_ids(&self, _: &[i64]) -> Result<Vec<User>, RepoError> {
                unimplemented!()
            }
            async fn find_by_username(&self, _: &str) -> Result<Option<User>, RepoError> {
                unimplemented!()
            }
            async fn search_by_username_prefix(
                &self,
                _: &str,
                _: &str,
                _: i64,
                _: i64,
            ) -> Result<Vec<User>, RepoError> {
                unimplemented!()
            }
            async fn set_username(&self, _: i64, _: &str) -> Result<Option<User>, RepoError> {
                unimplemented!()
            }
            async fn set_profile(
                &self,
                _: i64,
                _: crate::features::users::repository::ProfileUpdate<'_>,
            ) -> Result<Option<User>, RepoError> {
                unimplemented!()
            }
            async fn set_image(
                &self,
                _: i64,
                _: crate::features::users::image::ProfileImage,
                _: Option<&[u8]>,
            ) -> Result<Option<(User, Option<Vec<u8>>)>, RepoError> {
                unimplemented!()
            }
        }

        #[derive(Default)]
        struct FakeRepo {
            revoked: Mutex<Vec<i64>>,
            token: Mutex<Option<RefreshTokenRecord>>,
        }
        #[async_trait]
        impl AuthRepo for FakeRepo {
            async fn find_credentials(&self, _: &str) -> Result<Option<Credentials>, RepoError> {
                unimplemented!()
            }
            async fn create_user(&self, _: i64, _: &str, _: &str) -> Result<User, RepoError> {
                unimplemented!()
            }
            async fn set_password_hash(&self, _: i64, _: &str) -> Result<(), RepoError> {
                unimplemented!()
            }
            async fn find_password_hash(&self, _: i64) -> Result<Option<String>, RepoError> {
                unimplemented!()
            }
            async fn list_active_devices(&self, _: i64) -> Result<Vec<DeviceRecord>, RepoError> {
                unimplemented!()
            }
            async fn revoke_user_device(&self, _: i64, device_id: i64) -> Result<bool, RepoError> {
                self.revoked.lock().unwrap().push(device_id);
                Ok(device_id != 404)
            }
            async fn find_account(&self, _: i64) -> Result<Option<Account>, RepoError> {
                unimplemented!()
            }
            async fn store_code(
                &self,
                _: i64,
                _: CodePurpose,
                _: &[u8],
                _: DateTime<Utc>,
            ) -> Result<(), RepoError> {
                unimplemented!()
            }
            async fn consume_code(
                &self,
                _: i64,
                _: CodePurpose,
                _: &[u8],
                _: i32,
            ) -> Result<bool, RepoError> {
                unimplemented!()
            }
            async fn mark_email_verified(&self, _: i64) -> Result<(), RepoError> {
                unimplemented!()
            }
            async fn change_email(
                &self,
                _: i64,
                _: Option<&str>,
                _: &str,
                _: &str,
            ) -> Result<bool, RepoError> {
                unimplemented!()
            }
            async fn reset_password(
                &self,
                _: i64,
                _: &str,
                _: &str,
            ) -> Result<Option<Vec<i64>>, RepoError> {
                unimplemented!()
            }
            async fn revoke_other_devices(&self, _: i64, keep: i64) -> Result<Vec<i64>, RepoError> {
                let others: Vec<i64> = [1, 2, 3].into_iter().filter(|&d| d != keep).collect();
                self.revoked.lock().unwrap().extend(&others);
                Ok(others)
            }
            async fn create_device(&self, _: i64, _: i64, _: &NewDevice) -> Result<(), RepoError> {
                unimplemented!()
            }
            async fn insert_refresh_token(
                &self,
                _: i64,
                _: i64,
                _: &[u8],
                _: DateTime<Utc>,
            ) -> Result<(), RepoError> {
                unimplemented!()
            }
            async fn find_refresh_token(
                &self,
                _: &[u8],
            ) -> Result<Option<RefreshTokenRecord>, RepoError> {
                Ok(self.token.lock().unwrap().clone())
            }
            async fn rotate_refresh_token(
                &self,
                _: i64,
                _: i64,
                _: i64,
                _: &[u8],
                _: DateTime<Utc>,
            ) -> Result<bool, RepoError> {
                unimplemented!()
            }
            async fn revoke_device(&self, device_id: i64) -> Result<(), RepoError> {
                self.revoked.lock().unwrap().push(device_id);
                Ok(())
            }
            async fn is_device_revoked(&self, device_id: i64) -> Result<bool, RepoError> {
                Ok(self.revoked.lock().unwrap().contains(&device_id))
            }
        }

        #[derive(Default)]
        struct FakeEvents {
            revoked: Mutex<Vec<i64>>,
        }
        #[async_trait]
        impl EventBus for FakeEvents {
            async fn publish_to_users(&self, _: &[i64], _: Bytes) -> anyhow::Result<()> {
                unimplemented!()
            }
            async fn subscribe_user(&self, _: i64) -> anyhow::Result<BoxStream<'static, Bytes>> {
                unimplemented!()
            }
            async fn publish_device_revoked(&self, device_id: i64) -> anyhow::Result<()> {
                self.revoked.lock().unwrap().push(device_id);
                Ok(())
            }
        }

        fn setup() -> (AuthService, Arc<FakeRepo>, Arc<FakeEvents>) {
            let repo = Arc::new(FakeRepo::default());
            let events = Arc::new(FakeEvents::default());
            let service = AuthService::new(
                Arc::new(Passwords::new(1)),
                Arc::new(NoUsers),
                repo.clone(),
                Arc::new(TokenService::new(SigningKey::from_bytes(&[7u8; 32]))),
                Arc::new(Snowflake::new(1)),
                events.clone(),
                Arc::new(crate::common::mailer::LogMailer { show_body: false }),
            );
            (service, repo, events)
        }

        #[tokio::test]
        async fn logout_revokes_and_tells_sockets() {
            let (service, repo, events) = setup();
            assert!(!service.is_device_revoked(42).await.unwrap());
            service.logout(42).await.unwrap();
            assert_eq!(*repo.revoked.lock().unwrap(), vec![42]);
            assert_eq!(*events.revoked.lock().unwrap(), vec![42]);
            assert!(service.is_device_revoked(42).await.unwrap());
        }

        #[tokio::test]
        async fn refresh_reuse_revokes_and_tells_sockets() {
            let (service, repo, events) = setup();
            *repo.token.lock().unwrap() = Some(RefreshTokenRecord {
                id: 1,
                device_id: 7,
                user_id: 3,
                expires_at: Utc::now() + Duration::days(1),
                used_at: Some(Utc::now() - Duration::minutes(5)),
                device_revoked_at: None,
            });
            let err = service.refresh("stolen").await.err().unwrap();
            assert!(matches!(
                err,
                ApiError::Unauthorized("refresh_token_reused")
            ));
            assert_eq!(*events.revoked.lock().unwrap(), vec![7]);
        }

        #[tokio::test]
        async fn revoking_a_session_tells_its_sockets() {
            let (service, _, events) = setup();
            service.revoke_session(3, 2).await.unwrap();
            assert_eq!(*events.revoked.lock().unwrap(), vec![2]);
        }

        #[tokio::test]
        async fn revoking_someone_elses_session_is_not_found() {
            let (service, _, events) = setup();
            assert!(matches!(
                service.revoke_session(3, 404).await,
                Err(ApiError::NotFound)
            ));
            assert!(events.revoked.lock().unwrap().is_empty());
        }

        #[tokio::test]
        async fn revoking_other_sessions_keeps_this_one() {
            let (service, _, events) = setup();
            assert_eq!(service.revoke_other_sessions(3, 2).await.unwrap(), 2);
            assert_eq!(*events.revoked.lock().unwrap(), vec![1, 3]);
        }
    }
}
