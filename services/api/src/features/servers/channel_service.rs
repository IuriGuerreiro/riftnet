use std::collections::HashMap;
use std::sync::Arc;

use super::channel_grants::require_post;
use super::models::{Author, ChannelGrant};
use super::repository::PgServerRepo;
use super::service::channel_not_found;
use common::snowflake::{Snowflake, timestamp_ms};
use protocol::v1::{self, envelope::Payload};

use crate::common::error::ApiError;
use crate::common::events::EventBus;
use crate::features::attachments::service::AttachmentLinker;
use crate::features::messages::models::{MAX_CONTENT_BYTES, MAX_NONCE_LEN, Message};
use crate::features::messages::ops::{self, message_not_found, not_your_message};
use crate::features::messages::repository::{ChannelMessageRepo, ReactionRepo};

const PAGE_SIZE: usize = 50;

#[derive(derive_more::Constructor)]
pub struct ChannelMessageService {
    servers: Arc<PgServerRepo>,
    repo: Arc<dyn ChannelMessageRepo>,
    reactions: Arc<dyn ReactionRepo>,
    attachments: Arc<dyn AttachmentLinker>,
    events: Arc<dyn EventBus>,
    ids: Arc<Snowflake>,
}

impl ChannelMessageService {
    pub async fn history(
        &self,
        user_id: i64,
        req: v1::GetChannelHistory,
    ) -> Result<v1::ChannelHistory, ApiError> {
        let (channel_id, grant) = self.visible(user_id, req.channel_id).await?;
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
        ops::present(
            &*self.reactions,
            &*self.attachments,
            user_id,
            channel_id,
            &mut rows,
        )
        .await?;
        let author_ids = rows
            .iter()
            .map(|message| message.author_id)
            .collect::<Vec<_>>();
        let authors = self.servers.authors(grant.server_id, &author_ids).await?;
        Ok(v1::ChannelHistory {
            next_before_id,
            messages: rows
                .iter()
                .map(|message| to_channel_message(message, &authors))
                .collect(),
        })
    }

    pub async fn send(
        &self,
        user_id: i64,
        req: v1::SendChannelMessage,
    ) -> Result<v1::ChannelMessage, ApiError> {
        let (channel_id, server_id) = self.writable(user_id, req.channel_id).await?;
        let text = check_text(&req.text, !req.attachment_ids.is_empty())?;
        if req.nonce.is_empty() || req.nonce.len() > MAX_NONCE_LEN {
            return Err(ApiError::bad_request(
                "bad_nonce",
                "Nonce must be 1–64 bytes",
            ));
        }

        let (id, first) = self
            .repo
            .claim_nonce(channel_id, user_id, &req.nonce, self.ids.next_id() as i64)
            .await?;
        if !first {
            if let Some(existing) = self.repo.get(channel_id, id).await? {
                return self.signed(server_id, existing).await;
            }
            if self.repo.was_deleted(channel_id, id).await? {
                return Err(message_not_found());
            }
        }

        let reply_to = req.reply_to as i64;
        if reply_to != 0 && self.repo.get(channel_id, reply_to).await?.is_none() {
            return Err(ops::bad_reply());
        }
        let attachment_ids: Vec<i64> = req.attachment_ids.iter().map(|&id| id as i64).collect();
        let attachments = self
            .attachments
            .attach(user_id, channel_id, id, &attachment_ids)
            .await?;
        let message = Message {
            id,
            conversation_id: channel_id,
            author_id: user_id,
            seq: id,
            content: text.as_bytes().to_vec(),
            encryption: 0,
            edited_at: 0,
            attachments,
            reply_to,
            reactions: Vec::new(),
        };
        if !self.repo.insert_channel_message(&message).await? {
            let existing = self.repo.get(channel_id, id).await?.ok_or_else(|| {
                ApiError::Internal(anyhow::anyhow!(
                    "channel message missing after concurrent insert"
                ))
            })?;
            return self.signed(server_id, existing).await;
        }

        self.servers
            .record_activity(channel_id, id, user_id, text)
            .await;
        let message = self.signed(server_id, message).await?;
        self.publish(channel_id, Payload::ChannelMessage(message.clone()))
            .await;
        Ok(message)
    }

    pub async fn edit(
        &self,
        user_id: i64,
        req: v1::EditChannelMessage,
    ) -> Result<v1::ChannelMessageUpdated, ApiError> {
        let (channel_id, server_id) = self.writable(user_id, req.channel_id).await?;
        let mut message = self
            .repo
            .get(channel_id, req.message_id as i64)
            .await?
            .ok_or_else(message_not_found)?;
        if message.author_id != user_id {
            return Err(not_your_message());
        }
        let text = check_text(&req.text, !message.attachments.is_empty())?;
        message.content = text.as_bytes().to_vec();
        message.edited_at = chrono::Utc::now().timestamp_millis();
        if !self.repo.edit(&message, self.change_seq()).await? {
            return Err(message_not_found());
        }

        self.servers
            .record_activity(channel_id, message.id, user_id, text)
            .await;
        let updated = v1::ChannelMessageUpdated {
            message: Some(self.signed(server_id, message).await?),
        };
        self.publish(channel_id, Payload::ChannelMessageUpdated(updated.clone()))
            .await;
        Ok(updated)
    }

    pub async fn delete(
        &self,
        user_id: i64,
        req: v1::DeleteChannelMessage,
    ) -> Result<v1::ChannelMessageDeleted, ApiError> {
        let (channel_id, _) = self.visible(user_id, req.channel_id).await?;
        let message_id = req.message_id as i64;
        let deleted = v1::ChannelMessageDeleted {
            channel_id: req.channel_id,
            message_id: req.message_id,
        };
        let Some(message) = self.repo.get(channel_id, message_id).await? else {
            return Ok(deleted);
        };
        if message.author_id != user_id {
            return Err(not_your_message());
        }
        if !message.attachments.is_empty() {
            self.attachments
                .release(user_id, channel_id, message_id)
                .await?;
        }
        self.repo
            .delete(channel_id, message_id, self.change_seq())
            .await?;
        self.servers.forget_activity(channel_id, message_id).await;
        self.publish(channel_id, Payload::ChannelMessageDeleted(deleted))
            .await;
        Ok(deleted)
    }

    pub async fn react(
        &self,
        user_id: i64,
        (channel, message): (u64, u64),
        emoji: String,
        add: bool,
    ) -> Result<v1::ChannelReactionUpdated, ApiError> {
        ops::check_emoji(&emoji)?;
        let (channel_id, grant) = self.visible(user_id, channel).await?;
        if add {
            require_post(&grant)?;
        }
        let message_id = message as i64;
        if self.repo.get(channel_id, message_id).await?.is_none() {
            return Err(message_not_found());
        }
        let at = (channel_id, message_id);
        let change = ops::change_reaction(&*self.reactions, user_id, at, &emoji, add).await?;
        let updated = v1::ChannelReactionUpdated {
            channel_id: channel,
            message_id: message,
            count: change.count_of(&emoji),
            emoji,
            user_id: user_id as u64,
            added: add,
        };
        if change.changed {
            self.publish(channel_id, Payload::ChannelReactionUpdated(updated.clone()))
                .await;
        }
        Ok(updated)
    }

    pub async fn reactors(
        &self,
        user_id: i64,
        req: v1::GetChannelReactors,
    ) -> Result<Vec<i64>, ApiError> {
        let (channel_id, _) = self.visible(user_id, req.channel_id).await?;
        let at = (channel_id, req.message_id as i64);
        Ok(ops::reactors(&*self.reactions, at, &req.emoji).await?)
    }

    // WARN: same error for missing and hidden, so we never reveal which channels exist.
    async fn visible(
        &self,
        user_id: i64,
        channel_id: u64,
    ) -> Result<(i64, ChannelGrant), ApiError> {
        let id = i64::try_from(channel_id).map_err(|_| channel_not_found())?;
        let grant = self.servers.channel_grant(user_id, id).await?;
        Ok((id, grant.ok_or_else(channel_not_found)?))
    }

    async fn writable(&self, user_id: i64, channel_id: u64) -> Result<(i64, i64), ApiError> {
        let (id, grant) = self.visible(user_id, channel_id).await?;
        require_post(&grant)?;
        Ok((id, grant.server_id))
    }

    // INVARIANT: channel messages use their id as seq, so changes take a fresh id from the same clock.
    fn change_seq(&self) -> i64 {
        self.ids.next_id() as i64
    }

    async fn signed(
        &self,
        server_id: i64,
        mut message: Message,
    ) -> Result<v1::ChannelMessage, ApiError> {
        ops::sign_previews(&*self.attachments, std::slice::from_mut(&mut message)).await;
        let authors = self
            .servers
            .authors(server_id, &[message.author_id])
            .await?;
        Ok(to_channel_message(&message, &authors))
    }

    async fn publish(&self, channel_id: i64, payload: Payload) {
        let sent = match self.servers.channel_viewer_ids(channel_id).await {
            Ok(viewers) => self.events.push(&viewers, payload).await,
            Err(error) => Err(error.into()),
        };
        if let Err(error) = sent {
            tracing::warn!(%error, channel.id = channel_id, "channel message live delivery failed");
        }
    }
}

fn check_text(text: &str, has_attachments: bool) -> Result<&str, ApiError> {
    let text = text.trim();
    if (text.is_empty() && !has_attachments) || text.len() > MAX_CONTENT_BYTES {
        return Err(ApiError::bad_request(
            "invalid_message",
            "Message must be 1–8192 bytes",
        ));
    }
    Ok(text)
}

fn to_channel_message(message: &Message, authors: &HashMap<i64, Author>) -> v1::ChannelMessage {
    let author = authors.get(&message.author_id);
    v1::ChannelMessage {
        id: message.id as u64,
        channel_id: message.conversation_id as u64,
        author_id: message.author_id as u64,
        author_name: author.map_or_else(|| "Unknown user".into(), |a| a.name.clone()),
        author_is_bot: author.is_some_and(|a| a.is_bot),
        text: String::from_utf8_lossy(&message.content).into_owned(),
        edited_at: message.edited_at as u64,
        attachments: message.attachments.iter().map(Into::into).collect(),
        reactions: message.reactions.iter().map(Into::into).collect(),
        reply_to: message.reply_to as u64,
    }
}
