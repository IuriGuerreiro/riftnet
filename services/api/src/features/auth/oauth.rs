use std::time::Duration;

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD as B64;
use serde::Deserialize;
use sha2::{Digest, Sha256};

use crate::config::OAuthClient;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ProviderKind {
    Google,
    GitHub,
}

impl ProviderKind {
    pub fn name(self) -> &'static str {
        match self {
            Self::Google => "google",
            Self::GitHub => "github",
        }
    }

    pub fn parse(name: &str) -> Option<Self> {
        match name {
            "google" => Some(Self::Google),
            "github" => Some(Self::GitHub),
            _ => None,
        }
    }
}

#[derive(Debug, PartialEq, Eq)]
pub struct Identity {
    pub subject: String,
    pub email: Option<String>,
    pub email_verified: bool,
}

pub struct Endpoints {
    pub authorize: String,
    pub token: String,
    pub api: String,
}

impl Endpoints {
    fn for_kind(kind: ProviderKind) -> Self {
        match kind {
            ProviderKind::Google => Self {
                authorize: "https://accounts.google.com/o/oauth2/v2/auth".into(),
                token: "https://oauth2.googleapis.com/token".into(),
                api: "https://openidconnect.googleapis.com".into(),
            },
            ProviderKind::GitHub => Self {
                authorize: "https://github.com/login/oauth/authorize".into(),
                token: "https://github.com/login/oauth/access_token".into(),
                api: "https://api.github.com".into(),
            },
        }
    }
}

pub struct Provider {
    pub kind: ProviderKind,
    client: OAuthClient,
    endpoints: Endpoints,
    http: reqwest::Client,
}

impl Provider {
    pub fn new(kind: ProviderKind, client: OAuthClient) -> Self {
        Self::with_endpoints(kind, client, Endpoints::for_kind(kind))
    }

    pub fn with_endpoints(kind: ProviderKind, client: OAuthClient, endpoints: Endpoints) -> Self {
        Self {
            kind,
            client,
            endpoints,
            http: reqwest::Client::builder()
                .timeout(Duration::from_secs(15))
                .user_agent("Riftnet")
                .build()
                .expect("HTTP client"),
        }
    }

    pub fn authorize_url(&self, callback: &str, state: &str, verifier: &str) -> String {
        let scope = match self.kind {
            ProviderKind::Google => "openid email",
            ProviderKind::GitHub => "read:user user:email",
        };
        let mut url = reqwest::Url::parse(&self.endpoints.authorize).expect("valid authorize URL");
        url.query_pairs_mut()
            .append_pair("client_id", &self.client.id)
            .append_pair("redirect_uri", callback)
            .append_pair("response_type", "code")
            .append_pair("scope", scope)
            .append_pair("state", state)
            .append_pair("code_challenge", &pkce_challenge(verifier))
            .append_pair("code_challenge_method", "S256");
        if self.kind == ProviderKind::Google {
            url.query_pairs_mut()
                .append_pair("prompt", "select_account");
        }
        url.into()
    }

    #[tracing::instrument(name = "oauth identity", skip_all, err(Display), fields(otel.kind = "client", peer.service = self.kind.name()))]
    pub async fn identity(
        &self,
        code: &str,
        callback: &str,
        verifier: &str,
    ) -> anyhow::Result<Identity> {
        #[derive(Deserialize)]
        struct Token {
            access_token: String,
        }
        let token: Token = self
            .http
            .post(&self.endpoints.token)
            .header("Accept", "application/json")
            .form(&[
                ("grant_type", "authorization_code"),
                ("code", code),
                ("redirect_uri", callback),
                ("client_id", &self.client.id),
                ("client_secret", &self.client.secret),
                ("code_verifier", verifier),
            ])
            .send()
            .await?
            .error_for_status()?
            .json()
            .await?;
        match self.kind {
            ProviderKind::Google => self.google_identity(&token.access_token).await,
            ProviderKind::GitHub => self.github_identity(&token.access_token).await,
        }
    }

    async fn get<T: serde::de::DeserializeOwned>(
        &self,
        path: &str,
        token: &str,
    ) -> anyhow::Result<T> {
        Ok(self
            .http
            .get(format!("{}{path}", self.endpoints.api))
            .bearer_auth(token)
            .header("Accept", "application/json")
            .send()
            .await?
            .error_for_status()?
            .json()
            .await?)
    }

    async fn google_identity(&self, token: &str) -> anyhow::Result<Identity> {
        #[derive(Deserialize)]
        struct UserInfo {
            sub: String,
            email: Option<String>,
            #[serde(default)]
            email_verified: bool,
        }
        let info: UserInfo = self.get("/v1/userinfo", token).await?;
        Ok(Identity {
            subject: info.sub,
            email: info.email,
            email_verified: info.email_verified,
        })
    }

    async fn github_identity(&self, token: &str) -> anyhow::Result<Identity> {
        #[derive(Deserialize)]
        struct User {
            id: u64,
        }
        #[derive(Deserialize)]
        struct Email {
            email: String,
            primary: bool,
            verified: bool,
        }
        let user: User = self.get("/user", token).await?;
        let emails: Vec<Email> = self.get("/user/emails", token).await?;
        let primary = emails.into_iter().find(|e| e.primary);
        Ok(Identity {
            subject: user.id.to_string(),
            email_verified: primary.as_ref().is_some_and(|e| e.verified),
            email: primary.map(|e| e.email),
        })
    }
}

pub fn random_token() -> String {
    use rand::RngCore;
    let mut bytes = [0u8; 32];
    rand::rngs::OsRng.fill_bytes(&mut bytes);
    B64.encode(bytes)
}

pub fn pkce_challenge(verifier: &str) -> String {
    B64.encode(Sha256::digest(verifier.as_bytes()))
}

pub fn hash_secret(value: &str) -> Vec<u8> {
    Sha256::digest(value.as_bytes()).to_vec()
}

#[cfg(test)]
mod tests {
    use axum::routing::{get, post};
    use axum::{Form, Json, Router};
    use serde_json::json;

    use super::*;

    #[test]
    fn pkce_matches_rfc7636_example() {
        assert_eq!(
            pkce_challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
            "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
        );
    }

    #[test]
    fn authorize_url_carries_state_and_challenge() {
        let p = Provider::new(
            ProviderKind::GitHub,
            OAuthClient {
                id: "cid".into(),
                secret: "unused".into(),
            },
        );
        let url = reqwest::Url::parse(&p.authorize_url("https://api/cb", "st", "ver")).unwrap();
        let q: std::collections::HashMap<_, _> = url.query_pairs().into_owned().collect();
        assert_eq!(q["client_id"], "cid");
        assert_eq!(q["redirect_uri"], "https://api/cb");
        assert_eq!(q["state"], "st");
        assert_eq!(q["code_challenge"], pkce_challenge("ver"));
        assert_eq!(q["code_challenge_method"], "S256");
    }

    async fn mock(app: Router) -> String {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        format!("http://{addr}")
    }

    fn provider(kind: ProviderKind, base: &str) -> Provider {
        Provider::with_endpoints(
            kind,
            OAuthClient {
                id: "cid".into(),
                secret: "unused".into(),
            },
            Endpoints {
                authorize: format!("{base}/authorize"),
                token: format!("{base}/token"),
                api: base.into(),
            },
        )
    }

    fn token_route() -> axum::routing::MethodRouter {
        post(
            |Form(form): Form<std::collections::HashMap<String, String>>| async move {
                assert_eq!(form["code"], "the-code");
                assert_eq!(form["code_verifier"], "ver");
                Json(json!({ "access_token": "at" }))
            },
        )
    }

    #[tokio::test]
    async fn github_uses_primary_verified_email() {
        let base = mock(
            Router::new()
                .route("/token", token_route())
                .route("/user", get(|| async { Json(json!({ "id": 42 })) }))
                .route(
                    "/user/emails",
                    get(|| async {
                        Json(json!([
                            { "email": "old@example.com", "primary": false, "verified": true },
                            { "email": "me@example.com", "primary": true, "verified": true },
                        ]))
                    }),
                ),
        )
        .await;
        let id = provider(ProviderKind::GitHub, &base)
            .identity("the-code", "https://api/cb", "ver")
            .await
            .unwrap();
        assert_eq!(
            id,
            Identity {
                subject: "42".into(),
                email: Some("me@example.com".into()),
                email_verified: true,
            }
        );
    }

    #[tokio::test]
    async fn google_reads_userinfo() {
        let base = mock(Router::new().route("/token", token_route()).route(
            "/v1/userinfo",
            get(|| async {
                Json(json!({ "sub": "g-1", "email": "me@gmail.com", "email_verified": false }))
            }),
        ))
        .await;
        let id = provider(ProviderKind::Google, &base)
            .identity("the-code", "https://api/cb", "ver")
            .await
            .unwrap();
        assert_eq!(id.subject, "g-1");
        assert!(!id.email_verified);
    }
}
