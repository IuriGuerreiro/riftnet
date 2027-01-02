use std::time::{Duration, Instant};

use anyhow::{Context, anyhow};
use async_trait::async_trait;
use base64::Engine;
use base64::engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD};
use reqwest::StatusCode;
use ring::rand::SystemRandom;
use ring::signature::{RSA_PKCS1_SHA256, RsaKeyPair};
use serde::Deserialize;
use serde_json::{Value, json};
use tokio::sync::Mutex;

use super::models::Push;

const SCOPE: &str = "https://www.googleapis.com/auth/firebase.messaging";
const TIMEOUT: Duration = Duration::from_secs(10);
const RETRY_DELAY: Duration = Duration::from_secs(1);
const EXPIRY_MARGIN: Duration = Duration::from_secs(60);

#[derive(Clone, Deserialize)]
pub struct ServiceAccount {
    pub project_id: String,
    pub client_email: String,
    pub private_key: String,
    pub token_uri: String,
    #[serde(default = "default_api_url")]
    pub api_url: String,
}

fn default_api_url() -> String {
    "https://fcm.googleapis.com".into()
}

impl ServiceAccount {
    pub fn from_base64(encoded: &str) -> anyhow::Result<Self> {
        let json = STANDARD.decode(encoded.trim())?;
        serde_json::from_slice(&json).map_err(|_| anyhow!("not a service account key file"))
    }
}

#[derive(Debug, thiserror::Error)]
pub enum SendError {
    #[error("this phone no longer has the app")]
    Unregistered,
    #[error(transparent)]
    Failed(#[from] anyhow::Error),
}

#[async_trait]
pub trait PushSender: Send + Sync {
    async fn send(&self, token: &str, push: &Push) -> Result<(), SendError>;
}

struct AccessToken {
    value: String,
    expires: Instant,
}

pub struct FcmSender {
    http: reqwest::Client,
    account: ServiceAccount,
    key: RsaKeyPair,
    access: Mutex<Option<AccessToken>>,
}

impl FcmSender {
    pub fn new(account: ServiceAccount) -> anyhow::Result<Self> {
        let body: String = account
            .private_key
            .lines()
            .filter(|line| !line.starts_with("-----"))
            .collect();
        let der = STANDARD.decode(body).context("FCM private key")?;
        let key = RsaKeyPair::from_pkcs8(&der).map_err(|e| anyhow!("FCM private key: {e}"))?;
        Ok(Self {
            http: reqwest::Client::builder().timeout(TIMEOUT).build()?,
            account,
            key,
            access: Mutex::new(None),
        })
    }

    fn signed_claim(&self, now: i64) -> anyhow::Result<String> {
        let part = |value: Value| URL_SAFE_NO_PAD.encode(value.to_string());
        let header = part(json!({ "alg": "RS256", "typ": "JWT" }));
        let claims = part(json!({
            "iss": self.account.client_email,
            "scope": SCOPE,
            "aud": self.account.token_uri,
            "iat": now,
            "exp": now + 3600,
        }));
        let unsigned = format!("{header}.{claims}");
        let mut signature = vec![0; self.key.public().modulus_len()];
        self.key
            .sign(
                &RSA_PKCS1_SHA256,
                &SystemRandom::new(),
                unsigned.as_bytes(),
                &mut signature,
            )
            .map_err(|_| anyhow!("signing the FCM login failed"))?;
        Ok(format!("{unsigned}.{}", URL_SAFE_NO_PAD.encode(signature)))
    }

    async fn access_token(&self) -> anyhow::Result<String> {
        #[derive(Deserialize)]
        struct Granted {
            access_token: String,
            expires_in: u64,
        }

        let mut access = self.access.lock().await;
        if let Some(token) = access.as_ref().filter(|t| t.expires > Instant::now()) {
            return Ok(token.value.clone());
        }
        let assertion = self.signed_claim(chrono::Utc::now().timestamp())?;
        let granted: Granted = self
            .http
            .post(&self.account.token_uri)
            .form(&[
                ("grant_type", "urn:ietf:params:oauth:grant-type:jwt-bearer"),
                ("assertion", assertion.as_str()),
            ])
            .send()
            .await?
            .error_for_status()?
            .json()
            .await?;
        let lifetime = Duration::from_secs(granted.expires_in).saturating_sub(EXPIRY_MARGIN);
        *access = Some(AccessToken {
            value: granted.access_token.clone(),
            expires: Instant::now() + lifetime,
        });
        Ok(granted.access_token)
    }

    async fn attempt(&self, body: &Value) -> anyhow::Result<(StatusCode, Value)> {
        let access = self.access_token().await?;
        let url = format!(
            "{}/v1/projects/{}/messages:send",
            self.account.api_url, self.account.project_id
        );
        let response = self
            .http
            .post(url)
            .bearer_auth(&access)
            .json(body)
            .send()
            .await?;
        let status = response.status();
        if status == StatusCode::UNAUTHORIZED {
            let mut cached = self.access.lock().await;
            if cached.as_ref().is_some_and(|t| t.value == access) {
                *cached = None;
            }
        }
        Ok((status, response.json().await.unwrap_or_default()))
    }
}

fn error_code(body: &Value) -> &str {
    body["error"]["details"]
        .as_array()
        .into_iter()
        .flatten()
        .find_map(|detail| detail["errorCode"].as_str())
        .unwrap_or_default()
}

fn worth_retrying(status: StatusCode) -> bool {
    status.is_server_error()
        || matches!(
            status,
            StatusCode::UNAUTHORIZED | StatusCode::TOO_MANY_REQUESTS
        )
}

#[async_trait]
impl PushSender for FcmSender {
    #[tracing::instrument(name = "fcm send", skip_all, fields(otel.kind = "client", peer.service = "fcm"))]
    async fn send(&self, token: &str, push: &Push) -> Result<(), SendError> {
        let body = json!({ "message": {
            "token": token,
            "android": {
                "priority": if push.urgent { "HIGH" } else { "NORMAL" },
                "ttl": "86400s",
            },
            "data": push.data,
        }});
        let mut result = self.attempt(&body).await;
        if !matches!(&result, Ok((status, _)) if !worth_retrying(*status)) {
            tokio::time::sleep(RETRY_DELAY).await;
            result = self.attempt(&body).await;
        }
        let (status, answer) = result?;
        if status.is_success() {
            return Ok(());
        }
        match error_code(&answer) {
            "UNREGISTERED" | "SENDER_ID_MISMATCH" => Err(SendError::Unregistered),
            code => Err(anyhow!("FCM answered {status} {code}").into()),
        }
    }
}
