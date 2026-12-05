use std::sync::Arc;

use chrono::{Duration, Utc};
use common::snowflake::Snowflake;

use super::models::NewDevice;
use super::oauth::{Identity, Provider, ProviderKind, hash_secret, pkce_challenge, random_token};
use super::oauth_repo::{NewState, OAuthRepo};
use super::service::{AuthService, Session};
use crate::common::error::{ApiError, RepoError};

const STATE_TTL_MINUTES: i64 = 10;
const LOGIN_CODE_TTL_MINUTES: i64 = 2;

pub struct OAuthService {
    providers: Vec<Provider>,
    repo: Arc<dyn OAuthRepo>,
    auth: Arc<AuthService>,
    ids: Arc<Snowflake>,
    api_public_url: String,
    web_redirects: Vec<String>,
}

impl OAuthService {
    pub fn new(
        providers: Vec<Provider>,
        repo: Arc<dyn OAuthRepo>,
        auth: Arc<AuthService>,
        ids: Arc<Snowflake>,
        api_public_url: &str,
        web_origins: &[String],
    ) -> Self {
        Self {
            providers,
            repo,
            auth,
            ids,
            api_public_url: api_public_url.trim_end_matches('/').to_owned(),
            web_redirects: web_origins
                .iter()
                .filter(|o| o.starts_with("https://") || o.starts_with("http://"))
                .map(|o| format!("{}/auth/callback", o.trim_end_matches('/')))
                .collect(),
        }
    }

    pub fn enabled(&self) -> Vec<&'static str> {
        self.providers.iter().map(|p| p.kind.name()).collect()
    }

    fn provider(&self, name: &str) -> Result<&Provider, ApiError> {
        let kind = ProviderKind::parse(name).ok_or(ApiError::NotFound)?;
        self.providers
            .iter()
            .find(|p| p.kind == kind)
            .ok_or(ApiError::NotFound)
    }

    fn callback_url(&self, kind: ProviderKind) -> String {
        format!(
            "{}/auth/oauth/{}/callback",
            self.api_public_url,
            kind.name()
        )
    }

    #[tracing::instrument(name = "auth.oauth_start", skip_all, fields(provider))]
    pub async fn start(
        &self,
        provider: &str,
        redirect_uri: &str,
        app_challenge: &str,
    ) -> Result<String, ApiError> {
        let provider = self.provider(provider)?;
        if !self.redirect_allowed(redirect_uri) {
            return Err(ApiError::bad_request(
                "invalid_redirect_uri",
                "redirect_uri is not allowed",
            ));
        }
        if app_challenge.len() != 43
            || !app_challenge
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
        {
            return Err(ApiError::bad_request(
                "invalid_code_challenge",
                "code_challenge must be a base64url SHA-256",
            ));
        }
        let state = random_token();
        let verifier = random_token();
        self.repo
            .save_state(NewState {
                state_hash: &hash_secret(&state),
                provider: provider.kind.name(),
                redirect_uri,
                app_challenge,
                provider_verifier: &verifier,
                expires_at: Utc::now() + Duration::minutes(STATE_TTL_MINUTES),
            })
            .await?;
        Ok(provider.authorize_url(&self.callback_url(provider.kind), &state, &verifier))
    }

    // WARN: Err only for an unknown state (no safe redirect); other failures go back as ?error=.
    #[tracing::instrument(name = "auth.oauth_callback", skip_all, fields(provider, user.id = tracing::field::Empty, outcome = tracing::field::Empty))]
    pub async fn callback(
        &self,
        provider: &str,
        state: &str,
        code: Option<&str>,
    ) -> Result<String, ApiError> {
        let pending = self
            .repo
            .take_state(&hash_secret(state))
            .await?
            .filter(|p| p.provider == provider)
            .ok_or_else(|| ApiError::bad_request("invalid_state", "this login link expired"))?;
        let outcome = match code {
            None => Err("cancelled"),
            Some(code) => {
                self.finish(&pending.provider, code, &pending.provider_verifier)
                    .await
            }
        };
        let (key, value) = match outcome {
            Ok(user_id) => {
                tracing::Span::current().record("user.id", user_id);
                let login_code = random_token();
                self.repo
                    .save_login_code(
                        &hash_secret(&login_code),
                        user_id,
                        &pending.app_challenge,
                        Utc::now() + Duration::minutes(LOGIN_CODE_TTL_MINUTES),
                    )
                    .await?;
                ("code", login_code)
            }
            Err(error) => ("error", error.to_owned()),
        };
        tracing::Span::current()
            .record("outcome", if key == "code" { "ok" } else { value.as_str() });
        let mut url =
            reqwest::Url::parse(&pending.redirect_uri).map_err(|e| ApiError::Internal(e.into()))?;
        url.query_pairs_mut().append_pair(key, &value);
        Ok(url.into())
    }

    async fn finish(
        &self,
        provider: &str,
        code: &str,
        verifier: &str,
    ) -> Result<i64, &'static str> {
        let provider = self.provider(provider).map_err(|_| "provider_failed")?;
        let identity = provider
            .identity(code, &self.callback_url(provider.kind), verifier)
            .await
            .map_err(|e| {
                tracing::warn!(error = %e, "oauth provider exchange failed");
                "provider_failed"
            })?;
        self.resolve(provider.kind, identity).await
    }

    async fn resolve(&self, kind: ProviderKind, id: Identity) -> Result<i64, &'static str> {
        let internal = |e: RepoError| {
            tracing::error!(error = %e, "oauth account lookup failed");
            "server_error"
        };
        let name = kind.name();
        if let Some(user_id) = self
            .repo
            .find_identity(name, &id.subject)
            .await
            .map_err(internal)?
        {
            return Ok(user_id);
        }
        let email = match id.email {
            Some(email) if id.email_verified => email.trim().to_lowercase(),
            _ => return Err("email_not_verified"),
        };
        match self.repo.find_by_email(&email).await.map_err(internal)? {
            // WARN: verified only, or a pre-registered victim address becomes an account takeover.
            Some((user_id, true)) => {
                self.repo
                    .link_identity(user_id, name, &id.subject)
                    .await
                    .map_err(internal)?;
                Ok(user_id)
            }
            Some((_, false)) => Err("account_exists"),
            None => {
                let user_id = self.ids.next_id() as i64;
                match self
                    .repo
                    .create_user(user_id, &email, name, &id.subject)
                    .await
                {
                    Ok(()) => Ok(user_id),
                    Err(RepoError::Conflict) => Err("account_exists"),
                    Err(e) => Err(internal(e)),
                }
            }
        }
    }

    #[tracing::instrument(name = "auth.oauth_exchange", skip_all)]
    pub async fn exchange(
        &self,
        code: &str,
        verifier: &str,
        device: NewDevice,
    ) -> Result<Session, ApiError> {
        let invalid = || ApiError::bad_request("invalid_code", "this login link expired");
        let (user_id, challenge) = self
            .repo
            .take_login_code(&hash_secret(code))
            .await?
            .ok_or_else(invalid)?;
        if pkce_challenge(verifier) != challenge {
            return Err(invalid());
        }
        self.auth.session_for(user_id, device).await
    }

    fn redirect_allowed(&self, uri: &str) -> bool {
        if self.web_redirects.iter().any(|w| w == uri) {
            return true;
        }
        reqwest::Url::parse(uri).is_ok_and(|u| {
            u.scheme() == "http"
                && u.host_str() == Some("127.0.0.1")
                && u.port().is_some()
                && u.path() == "/callback"
                && u.query().is_none()
                && u.fragment().is_none()
                && u.username().is_empty()
        })
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;

    use async_trait::async_trait;
    use chrono::DateTime;

    use super::*;
    use crate::features::auth::oauth_repo::PendingState;

    #[derive(Default)]
    struct FakeRepo {
        identities: Mutex<Vec<(String, String, i64)>>,
        users: Mutex<Vec<(i64, String, bool)>>,
    }

    #[async_trait]
    impl OAuthRepo for FakeRepo {
        async fn save_state(&self, _: NewState<'_>) -> Result<(), RepoError> {
            Ok(())
        }
        async fn take_state(&self, _: &[u8]) -> Result<Option<PendingState>, RepoError> {
            Ok(None)
        }
        async fn find_identity(&self, p: &str, s: &str) -> Result<Option<i64>, RepoError> {
            Ok(self
                .identities
                .lock()
                .unwrap()
                .iter()
                .find(|(pp, ss, _)| pp == p && ss == s)
                .map(|x| x.2))
        }
        async fn find_by_email(&self, email: &str) -> Result<Option<(i64, bool)>, RepoError> {
            Ok(self
                .users
                .lock()
                .unwrap()
                .iter()
                .find(|u| u.1 == email)
                .map(|u| (u.0, u.2)))
        }
        async fn link_identity(&self, user_id: i64, p: &str, s: &str) -> Result<(), RepoError> {
            self.identities
                .lock()
                .unwrap()
                .push((p.into(), s.into(), user_id));
            Ok(())
        }
        async fn create_user(
            &self,
            id: i64,
            email: &str,
            p: &str,
            s: &str,
        ) -> Result<(), RepoError> {
            self.users.lock().unwrap().push((id, email.into(), true));
            self.link_identity(id, p, s).await
        }
        async fn save_login_code(
            &self,
            _: &[u8],
            _: i64,
            _: &str,
            _: DateTime<Utc>,
        ) -> Result<(), RepoError> {
            Ok(())
        }
        async fn take_login_code(&self, _: &[u8]) -> Result<Option<(i64, String)>, RepoError> {
            Ok(None)
        }
    }

    fn service(repo: Arc<FakeRepo>) -> OAuthService {
        OAuthService {
            providers: vec![],
            repo,
            auth: Arc::new(AuthService::for_tests()),
            ids: Arc::new(Snowflake::new(1)),
            api_public_url: "https://api.example.com".into(),
            web_redirects: vec!["https://app.example.com/auth/callback".into()],
        }
    }

    fn identity(subject: &str, email: &str, verified: bool) -> Identity {
        Identity {
            subject: subject.into(),
            email: Some(email.into()),
            email_verified: verified,
        }
    }

    #[test]
    fn redirect_allow_list() {
        let s = service(Arc::default());
        assert!(s.redirect_allowed("https://app.example.com/auth/callback"));
        assert!(s.redirect_allowed("http://127.0.0.1:53124/callback"));
        assert!(!s.redirect_allowed("https://evil.example.com/auth/callback"));
        assert!(!s.redirect_allowed("http://localhost:53124/callback"));
        assert!(!s.redirect_allowed("http://127.0.0.1/callback"));
        assert!(!s.redirect_allowed("http://127.0.0.1:1/callback?x=1"));
        assert!(!s.redirect_allowed("http://127.0.0.1:1/other"));
        assert!(!s.redirect_allowed("https://127.0.0.1:1/callback"));
    }

    #[tokio::test]
    async fn new_verified_email_creates_an_account() {
        let repo = Arc::new(FakeRepo::default());
        let s = service(repo.clone());
        let id = s
            .resolve(ProviderKind::GitHub, identity("7", "New@Example.com", true))
            .await
            .unwrap();
        assert_eq!(repo.users.lock().unwrap()[0].1, "new@example.com");
        let again = s
            .resolve(
                ProviderKind::GitHub,
                identity("7", "changed@example.com", true),
            )
            .await
            .unwrap();
        assert_eq!(id, again);
    }

    #[tokio::test]
    async fn unverified_provider_email_is_refused() {
        let s = service(Arc::default());
        assert_eq!(
            s.resolve(ProviderKind::Google, identity("g", "a@example.com", false))
                .await,
            Err("email_not_verified")
        );
    }

    #[tokio::test]
    async fn links_only_to_a_verified_local_email() {
        let repo = Arc::new(FakeRepo::default());
        repo.users.lock().unwrap().extend([
            (1, "v@example.com".into(), true),
            (2, "u@example.com".into(), false),
        ]);
        let s = service(repo.clone());
        assert_eq!(
            s.resolve(ProviderKind::Google, identity("g1", "v@example.com", true))
                .await,
            Ok(1)
        );
        assert_eq!(
            s.resolve(ProviderKind::Google, identity("g2", "u@example.com", true))
                .await,
            Err("account_exists")
        );
        assert_eq!(repo.identities.lock().unwrap().len(), 1);
    }

    mod postgres {
        use axum::routing::{get, post};
        use axum::{Json, Router};
        use bytes::Bytes;
        use ed25519_dalek::SigningKey;
        use futures::stream::BoxStream;
        use serde_json::json;
        use sqlx::PgPool;

        use super::*;
        use crate::common::events::EventBus;
        use crate::common::mailer::LogMailer;
        use crate::config::OAuthClient;
        use crate::features::auth::oauth::Endpoints;
        use crate::features::auth::oauth_repo::PgOAuthRepo;
        use crate::features::auth::passwords::Passwords;
        use crate::features::auth::repository::PgAuthRepo;
        use crate::features::auth::tokens::TokenService;
        use crate::features::users::repository::PgUserRepo;

        struct NoEvents;
        #[async_trait]
        impl EventBus for NoEvents {
            async fn publish_to_users(&self, _: &[i64], _: Bytes) -> anyhow::Result<()> {
                Ok(())
            }
            async fn subscribe_user(&self, _: i64) -> anyhow::Result<BoxStream<'static, Bytes>> {
                unimplemented!()
            }
        }

        async fn fake_github() -> String {
            let app = Router::new()
                .route("/token", post(|| async { Json(json!({ "access_token": "at" })) }))
                .route("/user", get(|| async { Json(json!({ "id": 99 })) }))
                .route(
                    "/user/emails",
                    get(|| async {
                        Json(json!([{ "email": "Oauth@Example.com", "primary": true, "verified": true }]))
                    }),
                );
            let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
            let addr = listener.local_addr().unwrap();
            tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
            format!("http://{addr}")
        }

        fn query(url: &str, key: &str) -> Option<String> {
            reqwest::Url::parse(url)
                .unwrap()
                .query_pairs()
                .find(|(k, _)| k == key)
                .map(|(_, v)| v.into_owned())
        }

        #[tokio::test]
        #[ignore = "requires local Postgres"]
        async fn full_flow_against_postgres() {
            let admin_url = std::env::var("IT_DATABASE_URL")
                .unwrap_or_else(|_| "postgres://app:app@127.0.0.1:55432/app".into());
            let admin = PgPool::connect(&admin_url).await.unwrap();
            let database = format!("oauth_flow_{}", rand::random::<u32>());
            sqlx::query(&format!("CREATE DATABASE {database}"))
                .execute(&admin)
                .await
                .unwrap();
            let base = admin_url.rsplit_once('/').unwrap().0;
            let pool = PgPool::connect(&format!("{base}/{database}"))
                .await
                .unwrap();
            let result = verify_flow(pool.clone()).await;
            pool.close().await;
            sqlx::query(&format!("DROP DATABASE {database}"))
                .execute(&admin)
                .await
                .unwrap();
            result.unwrap();
        }

        async fn verify_flow(pool: PgPool) -> anyhow::Result<()> {
            sqlx::migrate!("./migrations").run(&pool).await?;
            let ids = Arc::new(Snowflake::new(1));
            let auth = Arc::new(AuthService::new(
                Arc::new(Passwords::new(1)),
                Arc::new(PgUserRepo::new(pool.clone())),
                Arc::new(PgAuthRepo::new(pool.clone())),
                Arc::new(TokenService::new(SigningKey::from_bytes(&[7u8; 32]))),
                ids.clone(),
                Arc::new(NoEvents),
                Arc::new(LogMailer { show_body: false }),
            ));
            let github = fake_github().await;
            let service = OAuthService::new(
                vec![Provider::with_endpoints(
                    ProviderKind::GitHub,
                    OAuthClient {
                        id: "cid".into(),
                        secret: "unused".into(),
                    },
                    Endpoints {
                        authorize: format!("{github}/authorize"),
                        token: format!("{github}/token"),
                        api: github.clone(),
                    },
                )],
                Arc::new(PgOAuthRepo::new(pool.clone())),
                auth,
                ids,
                "http://api.test",
                &[],
            );
            let device = || NewDevice {
                name: "test".into(),
                platform: "desktop".into(),
            };
            let verifier = random_token();
            let redirect = "http://127.0.0.1:4567/callback";

            let authorize = service
                .start("github", redirect, &pkce_challenge(&verifier))
                .await?;
            let state = query(&authorize, "state").unwrap();
            let back = service
                .callback("github", &state, Some("provider-code"))
                .await?;
            assert!(back.starts_with(redirect));
            let code = query(&back, "code").unwrap();

            assert!(
                service
                    .exchange(&code, "wrong-verifier", device())
                    .await
                    .is_err()
            );
            let authorize = service
                .start("github", redirect, &pkce_challenge(&verifier))
                .await?;
            let state = query(&authorize, "state").unwrap();
            let back = service
                .callback("github", &state, Some("provider-code"))
                .await?;
            let code = query(&back, "code").unwrap();
            let session = service.exchange(&code, &verifier, device()).await?;
            assert!(service.exchange(&code, &verifier, device()).await.is_err());
            assert!(service.callback("github", &state, Some("x")).await.is_err());

            let email: Option<String> = sqlx::query_scalar("SELECT email FROM users WHERE id = $1")
                .bind(session.user.id)
                .fetch_one(&pool)
                .await?;
            assert_eq!(email.as_deref(), Some("oauth@example.com"));

            let state = query(
                &service
                    .start("github", redirect, &pkce_challenge(&verifier))
                    .await?,
                "state",
            )
            .unwrap();
            let back = service.callback("github", &state, None).await?;
            assert_eq!(query(&back, "error").as_deref(), Some("cancelled"));
            Ok(())
        }
    }
}
