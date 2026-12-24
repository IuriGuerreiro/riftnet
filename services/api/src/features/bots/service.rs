use std::sync::Arc;

use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use common::snowflake::Snowflake;
use rand::{RngCore, rngs::OsRng};
use sha2::{Digest, Sha256};

use super::models::{AddToServer, Bot, BotSession, InsertKey, KeyMetadata};
use super::repository::PgBotRepo;
use crate::common::error::ApiError;
use crate::common::events::EventBus;
use crate::features::users::service::MAX_DISPLAY_NAME_CHARS;

const KEY_PREFIX: &str = "rift_bot_";
const MAX_KEY_NAME_CHARS: usize = 100;
const MAX_BOTS_PER_OWNER: i64 = 25;
const MAX_ACTIVE_KEYS_PER_BOT: i64 = 10;

pub struct BotService {
    repo: Arc<PgBotRepo>,
    ids: Arc<Snowflake>,
    events: Arc<dyn EventBus>,
}

#[derive(serde::Serialize)]
pub struct IssuedKey {
    pub key: KeyMetadata,
    pub token: String,
}

impl BotService {
    pub fn new(repo: Arc<PgBotRepo>, ids: Arc<Snowflake>, events: Arc<dyn EventBus>) -> Self {
        Self { repo, ids, events }
    }

    pub async fn create(&self, owner: i64, name: &str) -> Result<Bot, ApiError> {
        let name = validate_name(name, MAX_DISPLAY_NAME_CHARS)?;
        let id = self.ids.next_id() as i64;
        self.repo
            .create(owner, name, id, MAX_BOTS_PER_OWNER)
            .await?
            .ok_or_else(|| {
                let message = format!("You can have up to {MAX_BOTS_PER_OWNER} bots");
                ApiError::conflict("too_many_bots", message)
            })
    }

    pub async fn list(&self, owner: i64) -> Result<Vec<Bot>, ApiError> {
        Ok(self.repo.list(owner).await?)
    }

    pub async fn owned(&self, owner: i64, bot_id: i64) -> Result<Bot, ApiError> {
        let bots = self.repo.list(owner).await?;
        bots.into_iter()
            .find(|bot| bot.id == bot_id)
            .ok_or(ApiError::NotFound)
    }

    pub async fn issue_key(
        &self,
        owner: i64,
        bot_id: i64,
        name: &str,
    ) -> Result<IssuedKey, ApiError> {
        let name = validate_name(name, MAX_KEY_NAME_CHARS)?;
        let mut secret = [0u8; 32];
        OsRng.fill_bytes(&mut secret);
        let token = format!("{KEY_PREFIX}{}", URL_SAFE_NO_PAD.encode(secret));
        let hash = Sha256::digest(token.as_bytes());
        let id = self.ids.next_id() as i64;
        let inserted = self
            .repo
            .insert_key(owner, bot_id, name, id, &hash, MAX_ACTIVE_KEYS_PER_BOT)
            .await?;
        match inserted {
            InsertKey::Added(key) => Ok(IssuedKey { key, token }),
            InsertKey::TooMany => Err(ApiError::conflict(
                "too_many_keys",
                format!(
                    "A bot can have up to {MAX_ACTIVE_KEYS_PER_BOT} working keys. Revoke one first"
                ),
            )),
            InsertKey::NotFound => Err(ApiError::NotFound),
        }
    }

    pub async fn list_keys(&self, owner: i64, bot_id: i64) -> Result<Vec<KeyMetadata>, ApiError> {
        self.repo
            .list_keys(owner, bot_id)
            .await?
            .ok_or(ApiError::NotFound)
    }

    pub async fn revoke_key(&self, owner: i64, bot_id: i64, key_id: i64) -> Result<(), ApiError> {
        if !self.repo.revoke_key(owner, bot_id, key_id).await? {
            return Err(ApiError::NotFound);
        }
        // WARN: a failed publish is only logged; the socket's next heartbeat then ends it.
        if let Err(error) = self.events.publish_device_revoked(key_id).await {
            tracing::warn!(%error, bot.key.id = key_id, "bot key revoke publish failed");
        }
        Ok(())
    }

    pub async fn require_owner(&self, owner: i64, bot_id: i64) -> Result<(), ApiError> {
        if !self.repo.is_owner(owner, bot_id).await? {
            return Err(ApiError::NotFound);
        }
        Ok(())
    }

    pub async fn add_to_server(
        &self,
        owner: i64,
        bot_id: i64,
        server_id: i64,
    ) -> Result<(), ApiError> {
        match self.repo.add_to_server(owner, bot_id, server_id).await? {
            AddToServer::Added => Ok(()),
            AddToServer::Banned => Err(ApiError::conflict(
                "server_banned",
                "This bot is banned from that server",
            )),
            AddToServer::NotFound => Err(ApiError::NotFound),
        }
    }

    pub fn is_bot_key(token: &str) -> bool {
        token.starts_with(KEY_PREFIX)
    }

    pub async fn session(&self, token: &str) -> Result<BotSession, ApiError> {
        self.repo
            .find_session(&key_hash(token)?)
            .await?
            .ok_or(ApiError::Unauthorized("invalid_bot_token"))
    }

    pub async fn is_key_revoked(&self, key_id: i64) -> Result<bool, ApiError> {
        Ok(self.repo.is_key_revoked(key_id).await?)
    }

    pub async fn authenticate(&self, token: &str) -> Result<Bot, ApiError> {
        self.repo
            .find_by_token_hash(&key_hash(token)?)
            .await?
            .ok_or(ApiError::Unauthorized("invalid_bot_token"))
    }
}

fn key_hash(token: &str) -> Result<[u8; 32], ApiError> {
    if token
        .strip_prefix(KEY_PREFIX)
        .is_none_or(|secret| secret.len() != 43)
    {
        return Err(ApiError::Unauthorized("invalid_bot_token"));
    }
    Ok(Sha256::digest(token.as_bytes()).into())
}

fn validate_name(name: &str, max: usize) -> Result<&str, ApiError> {
    let name = name.trim();
    if !(1..=max).contains(&name.chars().count()) || name.chars().any(char::is_control) {
        return Err(ApiError::bad_request(
            "invalid_name",
            format!("Name must be 1 to {max} characters with no control characters"),
        ));
    }
    Ok(name)
}
