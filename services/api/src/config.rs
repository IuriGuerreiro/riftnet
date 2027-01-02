use std::net::SocketAddr;
use std::path::PathBuf;

use anyhow::Context;
use axum::http::HeaderName;

use crate::features::push::fcm::ServiceAccount;

const PRODUCTION: &str = "production";
const GIB: i64 = 1 << 30;

pub struct Config {
    pub env: String,
    pub addr: SocketAddr,
    pub database_url: String,
    pub nats_url: String,
    pub redis_url: String,
    pub scylla_nodes: Vec<String>,
    pub scylla_keyspace: String,
    pub scylla_replication: u8,
    pub auth_concurrency: usize,
    pub signing_key_file: PathBuf,
    pub machine_id: u16,
    pub cors_origins: Vec<String>,
    pub s3_endpoint: String,
    pub s3_public_endpoint: Option<String>,
    pub s3_region: String,
    pub s3_bucket: String,
    pub s3_access_key: String,
    pub s3_secret_key: String,
    pub attachment_max_bytes: i64,
    pub attachment_user_max_bytes: i64,
    pub attachment_total_max_bytes: i64,
    pub attachment_min_free_bytes: i64,
    pub attachment_ttl_hours: u64,
    pub rate_limits: bool,
    pub client_ip_header: Option<HeaderName>,
    pub h264: bool,
    pub smtp_url: Option<String>,
    pub mail_from: String,
    pub api_public_url: String,
    pub google: Option<OAuthClient>,
    pub fcm: Option<ServiceAccount>,
}

#[derive(Clone)]
pub struct OAuthClient {
    pub id: String,
    pub secret: String,
}

fn oauth_client(prefix: &str) -> Option<OAuthClient> {
    let get = |k: &str| {
        std::env::var(format!("{prefix}_{k}"))
            .ok()
            .filter(|v| !v.is_empty())
    };
    Some(OAuthClient {
        id: get("CLIENT_ID")?,
        secret: get("CLIENT_SECRET")?,
    })
}

impl Config {
    pub fn from_env() -> anyhow::Result<Self> {
        let _ = dotenvy::dotenv();

        let auth_concurrency = env_or("AUTH_CONCURRENCY", "2").parse::<usize>()?;
        anyhow::ensure!(
            auth_concurrency > 0 && auth_concurrency <= 1024,
            "AUTH_CONCURRENCY must be 1..=1024"
        );

        let env = env_or("APP_ENV", "development");
        let fcm = std::env::var("FCM_SERVICE_ACCOUNT")
            .ok()
            .filter(|value| !value.trim().is_empty())
            .map(|value| ServiceAccount::from_base64(&value))
            .transpose()
            .context("FCM_SERVICE_ACCOUNT must be the base64 of the service account JSON")?;
        let min_free_gib: i64 = if env == PRODUCTION { 15 } else { 0 };
        let smtp_url = std::env::var("SMTP_URL").ok().filter(|s| !s.is_empty());

        Ok(Self {
            smtp_url,
            mail_from: env_or("MAIL_FROM", "Riftnet <no-reply@localhost>"),
            api_public_url: env_or("API_PUBLIC_URL", "http://127.0.0.1:7100"),
            google: oauth_client("GOOGLE"),
            fcm,
            env,
            addr: env_or("API_ADDR", "127.0.0.1:7100").parse()?,
            database_url: env_or("DATABASE_URL", "postgres://app:app@127.0.0.1:55432/app"),
            nats_url: env_or("NATS_URL", "nats://127.0.0.1:4222"),
            redis_url: env_or("REDIS_URL", "redis://127.0.0.1:6379"),
            scylla_nodes: env_or("SCYLLA_NODES", "127.0.0.1:9042")
                .split(',')
                .map(|s| s.trim().to_string())
                .collect(),
            scylla_keyspace: env_or("SCYLLA_KEYSPACE", "app"),
            scylla_replication: env_or("SCYLLA_REPLICATION", "1").parse()?,
            auth_concurrency,
            signing_key_file: env_or("API_SIGNING_KEY_FILE", "infra/.secrets/api_signing_key")
                .into(),
            machine_id: env_or("MACHINE_ID", "1").parse()?,
            s3_endpoint: env_or("S3_ENDPOINT", "http://127.0.0.1:7106"),
            s3_public_endpoint: std::env::var("S3_PUBLIC_ENDPOINT").ok(),
            s3_region: env_or("S3_REGION", "auto"),
            s3_bucket: env_or("S3_BUCKET", "attachments"),
            s3_access_key: env_or("S3_ACCESS_KEY", "minio"),
            s3_secret_key: env_or("S3_SECRET_KEY", "minio-dev-secret"),
            attachment_max_bytes: env_or("ATTACHMENT_MAX_BYTES", "104857600").parse()?,
            attachment_user_max_bytes: bytes_or("ATTACHMENT_USER_MAX_BYTES", GIB)?,
            attachment_total_max_bytes: bytes_or("ATTACHMENT_TOTAL_MAX_BYTES", 40 * GIB)?,
            attachment_min_free_bytes: bytes_or("ATTACHMENT_MIN_FREE_BYTES", min_free_gib * GIB)?,
            attachment_ttl_hours: env_or("ATTACHMENT_TTL_HOURS", "168").parse()?,
            rate_limits: parse_switch("RATE_LIMITS", &env_or("RATE_LIMITS", "on"))?,
            client_ip_header: std::env::var("CLIENT_IP_HEADER")
                .ok()
                .filter(|name| !name.is_empty())
                .map(|name| name.parse())
                .transpose()?,
            h264: parse_switch("H264", &env_or("H264", "on"))?,
            cors_origins: env_or(
                "CORS_ORIGINS",
                "http://localhost:7104,http://127.0.0.1:7104,https://server.tailcbbc1b.ts.net:7103,tauri://localhost,http://tauri.localhost,app://riftnet",
            )
            .split(',')
            .map(|s| s.trim().to_string())
            .collect(),
        })
    }
}

impl Config {
    #[cfg(debug_assertions)]
    pub(crate) fn dev_seed_password(&self) -> Option<String> {
        std::env::var("DEV_SEED_PASSWORD")
            .ok()
            .filter(|password| self.env == "development" && !password.is_empty())
    }

    pub fn is_production(&self) -> bool {
        self.env == PRODUCTION
    }
}

fn env_or(key: &str, default: &str) -> String {
    std::env::var(key).unwrap_or_else(|_| default.to_string())
}

fn bytes_or(key: &str, default: i64) -> anyhow::Result<i64> {
    env_or(key, &default.to_string())
        .parse()
        .with_context(|| format!("{key} must be a number of bytes"))
}

fn parse_switch(key: &str, value: &str) -> anyhow::Result<bool> {
    match value.trim().to_ascii_lowercase().as_str() {
        "on" | "true" | "1" | "yes" => Ok(true),
        "off" | "false" | "0" | "no" => Ok(false),
        other => anyhow::bail!("{key} must be on or off, got {other:?}"),
    }
}

#[cfg(test)]
mod tests {
    use super::parse_switch;

    #[test]
    fn switch_values() {
        assert!(parse_switch("X", "on").unwrap());
        assert!(parse_switch("X", "TRUE").unwrap());
        assert!(!parse_switch("X", "off").unwrap());
        assert!(!parse_switch("X", " 0 ").unwrap());
        assert!(parse_switch("X", "maybe").is_err());
    }
}
