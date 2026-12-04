//! Password hashing in the api itself. See docs/architecture/identity-auth.md.
//!
//! New hashes are argon2id with the crate defaults (19 MiB, 2 passes, 1 lane),
//! which match the OWASP minimum. bcrypt hashes imported from Zitadel still
//! verify and are upgraded to argon2id after the next successful login.

use std::sync::Arc;
use std::time::{Duration, Instant};

use argon2::Argon2;
use argon2::password_hash::rand_core::OsRng;
use argon2::password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString};
use tokio::sync::{Semaphore, SemaphorePermit};

const QUEUE_LIMIT: Duration = Duration::from_millis(250);

#[derive(Debug, thiserror::Error)]
pub enum PasswordError {
    #[error("password checks busy")]
    Busy,
    #[error(transparent)]
    Other(#[from] anyhow::Error),
}

#[derive(Debug, PartialEq, Eq)]
pub enum Verdict {
    Valid { needs_rehash: bool },
    Invalid,
}

/// Hashing is CPU-heavy, so it runs on blocking threads, at most
/// `concurrency` at a time. Waiting longer than 250 ms returns `Busy`.
pub struct Passwords {
    slots: Semaphore,
    // Checked when the email is unknown, so unknown emails take as long as known ones.
    dummy_hash: Arc<str>,
}

impl Passwords {
    pub fn new(concurrency: usize) -> Self {
        Self {
            slots: Semaphore::new(concurrency),
            dummy_hash: hash_now("not-a-real-password").into(),
        }
    }

    #[tracing::instrument(name = "password hash", skip_all, fields(outcome = tracing::field::Empty))]
    pub async fn hash(&self, password: &str) -> Result<String, PasswordError> {
        let _slot = self.slot().await?;
        let password = password.to_owned();
        let hash = tokio::task::spawn_blocking(move || hash_now(&password))
            .await
            .map_err(anyhow::Error::from)?;
        tracing::Span::current().record("outcome", "ok");
        Ok(hash)
    }

    /// `stored` is `None` when the email is unknown or the account has no
    /// password yet; the answer is then always `Invalid`, after the same work.
    #[tracing::instrument(name = "password verify", skip_all, fields(outcome = tracing::field::Empty))]
    pub async fn verify(
        &self,
        password: &str,
        stored: Option<&str>,
    ) -> Result<Verdict, PasswordError> {
        let _slot = self.slot().await?;
        let password = password.to_owned();
        let known = stored.is_some();
        let stored: Arc<str> = stored.map_or_else(|| self.dummy_hash.clone(), Into::into);
        let verdict = tokio::task::spawn_blocking(move || verify_now(&password, &stored))
            .await
            .map_err(anyhow::Error::from)?;
        let verdict = if known { verdict } else { Verdict::Invalid };
        let outcome = match verdict {
            Verdict::Valid { .. } => "ok",
            Verdict::Invalid => "invalid_credentials",
        };
        tracing::Span::current().record("outcome", outcome);
        Ok(verdict)
    }

    async fn slot(&self) -> Result<SemaphorePermit<'_>, PasswordError> {
        let start = Instant::now();
        let result = tokio::time::timeout(QUEUE_LIMIT, self.slots.acquire()).await;
        metrics::histogram!("auth_identity_queue_seconds").record(start.elapsed().as_secs_f64());
        match result {
            Ok(Ok(permit)) => Ok(permit),
            _ => {
                metrics::counter!("auth_identity_overload_total").increment(1);
                tracing::Span::current().record("outcome", "busy");
                Err(PasswordError::Busy)
            }
        }
    }
}

fn hash_now(password: &str) -> String {
    let salt = SaltString::generate(&mut OsRng);
    Argon2::default()
        .hash_password(password.as_bytes(), &salt)
        .expect("argon2 with default params never fails")
        .to_string()
}

fn verify_now(password: &str, stored: &str) -> Verdict {
    if stored.starts_with("$2") {
        // bcrypt imported from Zitadel.
        return match bcrypt::verify(password, stored) {
            Ok(true) => Verdict::Valid { needs_rehash: true },
            _ => Verdict::Invalid,
        };
    }
    let Ok(parsed) = PasswordHash::new(stored) else {
        tracing::warn!("stored password hash is not PHC formatted");
        return Verdict::Invalid;
    };
    if Argon2::default()
        .verify_password(password.as_bytes(), &parsed)
        .is_err()
    {
        return Verdict::Invalid;
    }
    let current = argon2::Params::default();
    let needs_rehash = parsed.algorithm != argon2::Algorithm::Argon2id.ident()
        || argon2::Params::try_from(&parsed).map_or(true, |p| {
            p.m_cost() != current.m_cost()
                || p.t_cost() != current.t_cost()
                || p.p_cost() != current.p_cost()
        });
    Verdict::Valid { needs_rehash }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn hash_then_verify() {
        let passwords = Passwords::new(2);
        let hash = passwords.hash("correct horse").await.unwrap();
        assert!(hash.starts_with("$argon2id$"));
        assert_eq!(
            passwords
                .verify("correct horse", Some(&hash))
                .await
                .unwrap(),
            Verdict::Valid {
                needs_rehash: false
            }
        );
        assert_eq!(
            passwords.verify("wrong horse", Some(&hash)).await.unwrap(),
            Verdict::Invalid
        );
    }

    #[tokio::test]
    async fn unknown_account_is_invalid_even_with_the_dummy_password() {
        let passwords = Passwords::new(2);
        assert_eq!(
            passwords.verify("not-a-real-password", None).await.unwrap(),
            Verdict::Invalid
        );
    }

    #[tokio::test]
    async fn zitadel_bcrypt_verifies_and_asks_for_rehash() {
        let passwords = Passwords::new(2);
        let legacy = bcrypt::hash_with_salt("old password", 4, [7u8; 16])
            .unwrap()
            .format_for_version(bcrypt::Version::TwoA);
        assert!(legacy.starts_with("$2a$"));
        assert_eq!(
            passwords
                .verify("old password", Some(&legacy))
                .await
                .unwrap(),
            Verdict::Valid { needs_rehash: true }
        );
        assert_eq!(
            passwords.verify("nope", Some(&legacy)).await.unwrap(),
            Verdict::Invalid
        );
    }

    #[tokio::test]
    async fn garbage_hash_is_invalid() {
        let passwords = Passwords::new(2);
        assert_eq!(
            passwords.verify("x", Some("garbage")).await.unwrap(),
            Verdict::Invalid
        );
    }

    #[tokio::test]
    async fn saturated_slots_reject_and_recover() {
        let passwords = Passwords::new(2);
        let first = passwords.slot().await.unwrap();
        let second = passwords.slot().await.unwrap();
        assert!(matches!(passwords.slot().await, Err(PasswordError::Busy)));
        drop(first);
        let recovered = passwords.slot().await.unwrap();
        drop((second, recovered));
        assert_eq!(passwords.slots.available_permits(), 2);
    }
}
