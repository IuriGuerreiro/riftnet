use std::collections::HashMap;
use std::sync::Arc;

use chrono::{DateTime, Utc};
use common::snowflake::Snowflake;
use protocol::Message as _;
use protocol::v1::{self, Envelope, envelope::Payload};

use super::models::{MAX_NOTE_CHARS, NewReport, ReportReason};
use super::repository::{BlockRepo, ReportRepo};
use crate::common::error::ApiError;
use crate::common::events::EventBus;
use crate::features::calls::service::CallService;
use crate::features::conversations::repository::ConversationRepo;
use crate::features::friends::service::FriendService;
use crate::features::messages::repository::MessageRepo;
use crate::features::presence::service::PresenceService;
use crate::features::users::models::User;
use crate::features::users::repository::UserRepo;

#[derive(Debug, Clone)]
pub struct BlockEntry {
    pub user: User,
    pub since: DateTime<Utc>,
}

#[derive(Debug, Clone)]
pub struct ReportInput {
    pub target_id: i64,
    pub message: Option<(i64, i64)>,
    pub reason: String,
    pub note: String,
    pub also_block: bool,
}

pub struct SafetyService {
    blocks: Arc<dyn BlockRepo>,
    reports: Arc<dyn ReportRepo>,
    users: Arc<dyn UserRepo>,
    conversations: Arc<dyn ConversationRepo>,
    messages: Arc<dyn MessageRepo>,
    friends: Arc<FriendService>,
    calls: Arc<CallService>,
    presence: Arc<PresenceService>,
    events: Arc<dyn EventBus>,
    ids: Arc<Snowflake>,
}

impl SafetyService {
    #[allow(clippy::too_many_arguments)]
    pub fn new(
        blocks: Arc<dyn BlockRepo>,
        reports: Arc<dyn ReportRepo>,
        users: Arc<dyn UserRepo>,
        conversations: Arc<dyn ConversationRepo>,
        messages: Arc<dyn MessageRepo>,
        friends: Arc<FriendService>,
        calls: Arc<CallService>,
        presence: Arc<PresenceService>,
        events: Arc<dyn EventBus>,
        ids: Arc<Snowflake>,
    ) -> Self {
        Self {
            blocks,
            reports,
            users,
            conversations,
            messages,
            friends,
            calls,
            presence,
            events,
            ids,
        }
    }

    #[tracing::instrument(name = "safety.list_blocks", skip_all, fields(user.id = me))]
    pub async fn list_blocks(&self, me: i64) -> Result<Vec<BlockEntry>, ApiError> {
        let rows = self.blocks.list(me).await?;
        let ids: Vec<i64> = rows.iter().map(|row| row.blocked_id).collect();
        let users: HashMap<i64, User> = self
            .users
            .find_by_ids(&ids)
            .await?
            .into_iter()
            .map(|user| (user.id, user))
            .collect();
        Ok(rows
            .into_iter()
            .filter_map(|row| {
                Some(BlockEntry {
                    user: users.get(&row.blocked_id)?.clone(),
                    since: row.created_at,
                })
            })
            .collect())
    }

    #[tracing::instrument(name = "safety.block", skip_all, fields(user.id = me))]
    pub async fn block(&self, me: i64, target_id: i64) -> Result<BlockEntry, ApiError> {
        let target = self.target(me, target_id).await?;
        self.blocks.block(me, target.id).await?;
        // INVARIANT: the follow-up steps run on every request, not only on the first
        // insert, so retrying a block that failed halfway finishes the job.
        self.friends.sever(me, target.id).await?;
        self.calls.end_dm_call(me, target.id).await;
        self.presence.refresh_pair(me, target.id).await;
        self.push(me, &target, true).await;
        Ok(BlockEntry {
            user: target,
            since: Utc::now(),
        })
    }

    #[tracing::instrument(name = "safety.unblock", skip_all, fields(user.id = me))]
    pub async fn unblock(&self, me: i64, target_id: i64) -> Result<(), ApiError> {
        if self.blocks.unblock(me, target_id).await?
            && let Some(target) = self.users.find_by_id(target_id).await?
        {
            self.presence.refresh_pair(me, target.id).await;
            self.push(me, &target, false).await;
        }
        Ok(())
    }

    #[tracing::instrument(name = "safety.report", skip_all, fields(user.id = me))]
    pub async fn report(&self, me: i64, input: ReportInput) -> Result<(), ApiError> {
        let reason = ReportReason::parse(&input.reason)?;
        let note = input.note.trim().to_string();
        // WARN: Postgres TEXT rejects NUL bytes, which would surface as a 500.
        if note.contains('\0') {
            return Err(ApiError::bad_request(
                "bad_note",
                "the note has invalid characters",
            ));
        }
        if note.chars().count() > MAX_NOTE_CHARS {
            return Err(ApiError::bad_request(
                "note_too_long",
                "the note can be at most 1000 characters",
            ));
        }
        let target = self.target(me, input.target_id).await?;
        if let Some((conversation_id, message_id)) = input.message {
            self.check_reported_message(me, target.id, conversation_id, message_id)
                .await?;
        }

        self.reports
            .create(&NewReport {
                id: self.ids.next_id() as i64,
                reporter_id: me,
                target_id: target.id,
                message: input.message,
                reason,
                note,
            })
            .await?;
        if input.also_block {
            self.block(me, target.id).await?;
        }
        Ok(())
    }

    // INVARIANT: the reporter must see the message and it must be the target's own.
    async fn check_reported_message(
        &self,
        me: i64,
        target_id: i64,
        conversation_id: i64,
        message_id: i64,
    ) -> Result<(), ApiError> {
        let bad = || ApiError::bad_request("message_not_found", "message not found");
        self.conversations
            .get(conversation_id)
            .await?
            .filter(|c| c.member_ids.contains(&me))
            .ok_or_else(bad)?;
        self.messages
            .get(conversation_id, message_id)
            .await?
            .filter(|m| m.author_id == target_id)
            .ok_or_else(bad)?;
        Ok(())
    }

    async fn target(&self, me: i64, target_id: i64) -> Result<User, ApiError> {
        if target_id == me {
            return Err(ApiError::bad_request(
                "cannot_target_self",
                "you can't do that to yourself",
            ));
        }
        self.users
            .find_by_id(target_id)
            .await?
            .ok_or(ApiError::NotFound)
    }

    // INVARIANT: only the blocker's sockets. Telling the other side would reveal the block.
    async fn push(&self, me: i64, about: &User, blocked: bool) {
        let envelope = Envelope {
            id: 0,
            payload: Some(Payload::BlockUpdated(v1::BlockUpdated {
                user: Some(about.into()),
                blocked,
            })),
        };
        if let Err(err) = self
            .events
            .publish_to_users(&[me], envelope.encode_to_vec().into())
            .await
        {
            tracing::warn!(error = %err, "block push failed");
        }
    }
}
