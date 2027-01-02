use std::time::{Duration, Instant};

use anyhow::{Context, ensure};
use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD as B64;
use chrono::Utc;
use ring::signature::{RSA_PKCS1_2048_8192_SHA256, RsaPublicKeyComponents};
use serde::Deserialize;
use serde::de::DeserializeOwned;
use tokio::sync::Mutex;

use super::oauth::Identity;

const ISSUERS: [&str; 2] = ["https://accounts.google.com", "accounts.google.com"];
const KEYS_FRESH: Duration = Duration::from_secs(3600);
const KEYS_RETRY: Duration = Duration::from_secs(60);

#[derive(Clone, Deserialize)]
struct Key {
    kid: String,
    n: String,
    e: String,
}

#[derive(Deserialize)]
struct Header {
    alg: String,
    kid: String,
}

#[derive(Deserialize)]
struct Claims {
    iss: String,
    aud: String,
    exp: i64,
    sub: String,
    nonce: String,
    email: Option<String>,
    #[serde(default)]
    email_verified: bool,
    hd: Option<String>,
}

pub struct IdTokenVerifier {
    keys_url: String,
    http: reqwest::Client,
    keys: Mutex<Option<(Instant, Vec<Key>)>>,
}

impl IdTokenVerifier {
    pub fn new(keys_url: String, http: reqwest::Client) -> Self {
        Self {
            keys_url,
            http,
            keys: Mutex::new(None),
        }
    }

    pub async fn verify(&self, token: &str, audience: &str) -> anyhow::Result<(Identity, String)> {
        let (signed, signature) = token.rsplit_once('.').context("not a JWT")?;
        let (header, claims) = signed.split_once('.').context("not a JWT")?;
        let header: Header = part(header)?;
        ensure!(header.alg == "RS256", "unexpected algorithm");

        let key = self.key(&header.kid).await?;
        RsaPublicKeyComponents {
            n: B64.decode(key.n)?,
            e: B64.decode(key.e)?,
        }
        .verify(
            &RSA_PKCS1_2048_8192_SHA256,
            signed.as_bytes(),
            &B64.decode(signature)?,
        )
        .map_err(|_| anyhow::anyhow!("bad signature"))?;

        let claims: Claims = part(claims)?;
        ensure!(ISSUERS.contains(&claims.iss.as_str()), "unexpected issuer");
        ensure!(claims.aud == audience, "made for another app");
        ensure!(claims.exp > Utc::now().timestamp(), "expired");
        let identity = Identity {
            subject: claims.sub,
            email: claims.email,
            email_verified: claims.email_verified,
            workspace: claims.hd.is_some(),
        };
        Ok((identity, claims.nonce))
    }

    async fn key(&self, kid: &str) -> anyhow::Result<Key> {
        #[derive(Deserialize)]
        struct Keys {
            keys: Vec<serde_json::Value>,
        }
        let mut cached = self.keys.lock().await;
        let usable = cached.as_ref().is_some_and(|(at, keys)| {
            let known = keys.iter().any(|k| k.kid == kid);
            at.elapsed() < if known { KEYS_FRESH } else { KEYS_RETRY }
        });
        if !usable {
            let fetched: Keys = self
                .http
                .get(&self.keys_url)
                .send()
                .await?
                .error_for_status()?
                .json()
                .await?;
            let rsa = |key| serde_json::from_value(key).ok();
            let keys = fetched.keys.into_iter().filter_map(rsa).collect();
            *cached = Some((Instant::now(), keys));
        }
        cached
            .iter()
            .flat_map(|(_, keys)| keys)
            .find(|k| k.kid == kid)
            .cloned()
            .context("unknown signing key")
    }
}

fn part<T: DeserializeOwned>(encoded: &str) -> anyhow::Result<T> {
    Ok(serde_json::from_slice(&B64.decode(encoded)?)?)
}

#[cfg(test)]
pub mod tests {
    use std::process::Command;

    use axum::routing::get;
    use axum::{Json, Router};
    use ring::rand::SystemRandom;
    use ring::signature::{RSA_PKCS1_SHA256, RsaKeyPair};
    use serde_json::{Value, json};

    use super::*;

    pub struct Signer(RsaKeyPair);

    impl Signer {
        pub fn generate() -> Self {
            let made = Command::new("openssl")
                .args(["genpkey", "-quiet", "-algorithm", "RSA", "-outform", "DER"])
                .args(["-pkeyopt", "rsa_keygen_bits:2048"])
                .output()
                .unwrap();
            Self(RsaKeyPair::from_der(&made.stdout).unwrap())
        }

        pub fn keys(&self) -> Value {
            let key: RsaPublicKeyComponents<Vec<u8>> = self.0.public().into();
            json!({ "keys": [
                { "kid": "ec", "kty": "EC", "x": "", "y": "" },
                { "kid": "k1", "n": B64.encode(key.n), "e": B64.encode(key.e) },
            ] })
        }

        pub fn sign(&self, claims: &Value) -> String {
            let header = json!({ "alg": "RS256", "kid": "k1" });
            let part = |v: &Value| B64.encode(v.to_string());
            let signed = format!("{}.{}", part(&header), part(claims));
            let mut signature = vec![0; self.0.public().modulus_len()];
            self.0
                .sign(
                    &RSA_PKCS1_SHA256,
                    &SystemRandom::new(),
                    signed.as_bytes(),
                    &mut signature,
                )
                .unwrap();
            format!("{signed}.{}", B64.encode(signature))
        }
    }

    pub fn claims(nonce: &str) -> Value {
        json!({
            "iss": "https://accounts.google.com",
            "aud": "cid",
            "exp": Utc::now().timestamp() + 600,
            "sub": "99",
            "nonce": nonce,
            "email": "Oauth@Example.com",
            "email_verified": true,
        })
    }

    #[tokio::test]
    async fn accepts_only_googles_token_for_this_app() {
        let signer = Signer::generate();
        let keys = signer.keys();
        let app = Router::new().route("/certs", get(|| async { Json(keys) }));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/certs", listener.local_addr().unwrap());
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        let verifier = IdTokenVerifier::new(url, reqwest::Client::new());

        let good = signer.sign(&claims("n1"));
        let (identity, nonce) = verifier.verify(&good, "cid").await.unwrap();
        assert_eq!((identity.subject.as_str(), nonce.as_str()), ("99", "n1"));
        assert!(identity.email_verified);

        for (field, value) in [
            ("aud", json!("someone-else")),
            ("iss", json!("https://evil.example.com")),
            ("exp", json!(Utc::now().timestamp() - 1)),
            ("nonce", Value::Null),
        ] {
            let mut bad = claims("n1");
            bad[field] = value;
            assert!(
                verifier.verify(&signer.sign(&bad), "cid").await.is_err(),
                "{field}"
            );
        }

        let forged = Signer::generate().sign(&claims("n1"));
        assert!(verifier.verify(&forged, "cid").await.is_err());
        let (head, rest) = good.split_once('.').unwrap();
        let (_, signature) = rest.split_once('.').unwrap();
        let mut other = claims("n1");
        other["sub"] = json!("1");
        let swapped = format!("{head}.{}.{signature}", B64.encode(other.to_string()));
        assert!(verifier.verify(&swapped, "cid").await.is_err());
        let none = B64.encode(json!({ "alg": "none", "kid": "k1" }).to_string());
        assert!(
            verifier
                .verify(&format!("{none}.{rest}"), "cid")
                .await
                .is_err()
        );
        assert!(verifier.verify("junk", "cid").await.is_err());
    }
}
