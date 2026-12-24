use std::collections::HashMap;
use std::sync::Arc;

use super::models::Author;
use super::repository::PgServerRepo;
use super::service::channel_not_found;
use crate::features::messages::repository::ChannelMessageRepo;
use common::snowflake::{Snowflake, timestamp_ms};
use protocol::v1::{self, envelope::Payload};

use crate::common::error::ApiError;
use crate::common::events::EventBus;
use crate::features::messages::models::{MAX_CONTENT_BYTES, MAX_NONCE_LEN, Message};

const PAGE_SIZE: usize = 50;

pub struct ChannelMessageService {
    servers: Arc<PgServerRepo>,
    repo: Arc<dyn ChannelMessageRepo>,
    events: Arc<dyn EventBus>,
    ids: Arc<Snowflake>,
}

impl ChannelMessageService {
    pub fn new(
        servers: Arc<PgServerRepo>,
        repo: Arc<dyn ChannelMessageRepo>,
        events: Arc<dyn EventBus>,
        ids: Arc<Snowflake>,
    ) -> Self {
        Self {
            servers,
            repo,
            events,
            ids,
        }
    }

    pub async fn history(
        &self,
        user_id: i64,
        req: v1::GetChannelHistory,
    ) -> Result<v1::ChannelHistory, ApiError> {
        let channel_id = i64::try_from(req.channel_id).map_err(|_| channel_not_found())?;
        self.servers
            .channel_grant(user_id, channel_id)
            .await?
            .ok_or_else(channel_not_found)?;
        let before_id = match req.before_id {
            0 => None,
            id => Some(
                i64::try_from(id)
                    .map_err(|_| ApiError::bad_request("bad_cursor", "Invalid message cursor"))?,
            ),
        };
        if before_id.is_some_and(|id| {
            timestamp_ms(id as u64) > chrono::Utc::now().timestamp_millis() as u64 + 60_000
        }) {
            return Err(ApiError::bad_request(
                "bad_cursor",
                "Invalid message cursor",
            ));
        }
        let mut rows = self
            .repo
            .history(channel_id, before_id, PAGE_SIZE + 1, channel_id)
            .await?;
        let next_before_id = if rows.len() > PAGE_SIZE {
            rows.truncate(PAGE_SIZE);
            rows.last().map_or(0, |message| message.id as u64)
        } else {
            0
        };
        let author_ids = rows
            .iter()
            .map(|message| message.author_id)
            .collect::<Vec<_>>();
        let authors = self.servers.authors(&author_ids).await?;
        Ok(v1::ChannelHistory {
            next_before_id,
            messages: rows
                .into_iter()
                .map(|message| to_channel_message(message, &authors))
                .collect(),
        })
    }

    pub async fn send(
        &self,
        user_id: i64,
        req: v1::SendChannelMessage,
    ) -> Result<v1::ChannelMessage, ApiError> {
        let channel_id = i64::try_from(req.channel_id).map_err(|_| channel_not_found())?;
        let grant = self
            .servers
            .channel_grant(user_id, channel_id)
            .await?
            .ok_or_else(channel_not_found)?;
        if !grant.can_post {
            return Err(ApiError::forbidden(
                "channel_read_only",
                "You can read this channel but not post in it",
            ));
        }
        let text = req.text.trim();
        if text.is_empty() || text.len() > MAX_CONTENT_BYTES {
            return Err(ApiError::bad_request(
                "invalid_message",
                "Message must be 1–8192 bytes",
            ));
        }
        if req.nonce.is_empty() || req.nonce.len() > MAX_NONCE_LEN {
            return Err(ApiError::bad_request(
                "bad_nonce",
                "Nonce must be 1–64 bytes",
            ));
        }

        let authors = self.servers.authors(&[user_id]).await?;
        let (id, first) = self
            .repo
            .claim_nonce(channel_id, user_id, &req.nonce, self.ids.next_id() as i64)
            .await?;
        if !first && let Some(message) = self.repo.get(channel_id, id).await? {
            return Ok(to_channel_message(message, &authors));
        }
        let message = Message {
            id,
            conversation_id: channel_id,
            author_id: user_id,
            seq: id,
            content: text.as_bytes().to_vec(),
            encryption: 0,
            edited_at: 0,
            attachments: Vec::new(),
            reply_to: 0,
            reactions: Vec::new(),
        };
        if !self.repo.insert_channel_message(&message).await? {
            let existing = self.repo.get(channel_id, id).await?.ok_or_else(|| {
                ApiError::Internal(anyhow::anyhow!(
                    "channel message missing after concurrent insert"
                ))
            })?;
            return Ok(to_channel_message(existing, &authors));
        }

        let message = to_channel_message(message, &authors);
        if let Err(error) = self.publish(channel_id, &message).await {
            tracing::warn!(%error, channel.id = channel_id, "channel message live delivery failed");
        }
        Ok(message)
    }

    async fn publish(&self, channel_id: i64, message: &v1::ChannelMessage) -> anyhow::Result<()> {
        let viewers = self.servers.channel_viewer_ids(channel_id).await?;
        let payload = Payload::ChannelMessage(message.clone());
        self.events.push(&viewers, payload).await
    }
}

fn to_channel_message(message: Message, authors: &HashMap<i64, Author>) -> v1::ChannelMessage {
    let author = authors.get(&message.author_id);
    v1::ChannelMessage {
        id: message.id as u64,
        channel_id: message.conversation_id as u64,
        author_id: message.author_id as u64,
        author_name: author.map_or_else(|| "Unknown user".into(), |a| a.name.clone()),
        author_is_bot: author.is_some_and(|a| a.is_bot),
        text: String::from_utf8_lossy(&message.content).into_owned(),
    }
}
