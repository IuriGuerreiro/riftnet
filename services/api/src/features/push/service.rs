use std::collections::BTreeSet;
use std::sync::Arc;

use protocol::v1::Message;

use super::content;
use super::fcm::{PushSender, SendError};
use super::models::{Event, Phone, Preview, Push};
use super::repository::PushRepo;
use super::shown::ShownStore;
use crate::common::error::ApiError;
use crate::features::conversations::models::Kind;
use crate::features::conversations::repository::ConversationRepo;
use crate::features::users::repository::UserRepo;

const MAX_TOKEN_BYTES: usize = 4096;

#[derive(derive_more::Constructor)]
pub struct PushService {
    repo: Arc<dyn PushRepo>,
    shown: Arc<dyn ShownStore>,
    users: Arc<dyn UserRepo>,
    conversations: Arc<dyn ConversationRepo>,
    sender: Option<Arc<dyn PushSender>>,
}

impl PushService {
    #[tracing::instrument(name = "push.register", skip_all, fields(device.id = device_id))]
    pub async fn register(
        &self,
        device_id: i64,
        token: &str,
        preview: Preview,
    ) -> Result<(), ApiError> {
        if token.is_empty() || token.len() > MAX_TOKEN_BYTES {
            return Err(ApiError::bad_request(
                "bad_push_token",
                "push token must be 1-4096 characters",
            ));
        }
        if !self.repo.save(device_id, token, preview).await? {
            return Err(ApiError::Unauthorized("session_revoked"));
        }
        Ok(())
    }

    #[tracing::instrument(name = "push.unregister", skip_all, fields(device.id = device_id))]
    pub async fn unregister(&self, device_id: i64) -> Result<(), ApiError> {
        Ok(self.repo.forget_device(device_id).await?)
    }

    #[tracing::instrument(name = "push.deliver", skip_all)]
    pub async fn deliver(&self, event: Event) {
        let Some(sender) = &self.sender else { return };
        let tag = event.tag();
        let result = match event {
            Event::Message { to, message } => self.message(&**sender, &tag, &to, &message).await,
            Event::FriendRequest { to, from } => {
                match self
                    .repo
                    .phones_for_friend_request(to, from.id as i64)
                    .await
                {
                    Ok(phones) => {
                        self.alert(&**sender, &tag, &phones, |preview| {
                            content::friend_request(&from, preview)
                        })
                        .await
                    }
                    Err(error) => Err(error.into()),
                }
            }
            Event::Clear { user_id, tag } => self.clear(&**sender, user_id, &tag).await,
        };
        if let Err(error) = result {
            tracing::warn!(%error, "push delivery failed");
        }
    }

    async fn message(
        &self,
        sender: &dyn PushSender,
        tag: &str,
        to: &[i64],
        message: &Message,
    ) -> anyhow::Result<()> {
        let author_id = message.author_id as i64;
        let conversation_id = message.conversation_id as i64;
        let phones = self
            .repo
            .phones_for_message(to, author_id, conversation_id)
            .await?;
        if phones.is_empty() {
            return Ok(());
        }
        let author = self
            .users
            .find_by_id(author_id)
            .await?
            .and_then(|user| user.display_name.or(user.username))
            .unwrap_or_else(|| "Someone".into());
        let group = self
            .conversations
            .get(conversation_id)
            .await?
            .filter(|c| c.kind == Kind::Group)
            .map(|c| {
                if c.name.is_empty() {
                    "a group".into()
                } else {
                    c.name
                }
            });
        self.alert(sender, tag, &phones, |preview| {
            content::message(message, &author, group.as_deref(), preview)
        })
        .await
    }

    async fn alert(
        &self,
        sender: &dyn PushSender,
        tag: &str,
        phones: &[Phone],
        content: impl Fn(Preview) -> Push + Sync,
    ) -> anyhow::Result<()> {
        let users: BTreeSet<i64> = phones.iter().map(|phone| phone.user_id).collect();
        for user_id in users {
            self.shown.mark(user_id, tag).await?;
        }
        self.send_all(sender, phones, content).await;
        Ok(())
    }

    async fn clear(&self, sender: &dyn PushSender, user_id: i64, tag: &str) -> anyhow::Result<()> {
        if self.shown.take(user_id, tag).await? {
            let sent = match self.repo.phones(user_id).await {
                Ok(phones) => {
                    let clear = |_| content::clear(tag);
                    self.send_all(sender, &phones, clear).await
                }
                Err(error) => {
                    tracing::warn!(%error, "finding the phones to clear failed");
                    false
                }
            };
            // INVARIANT: a failed clear stays marked, so the next read tries again.
            if !sent {
                self.shown.mark(user_id, tag).await?;
            }
        }
        Ok(())
    }

    async fn send_all(
        &self,
        sender: &dyn PushSender,
        phones: &[Phone],
        content: impl Fn(Preview) -> Push + Sync,
    ) -> bool {
        let sent = futures::future::join_all(phones.iter().map(|phone| {
            let push = content(phone.preview);
            async move {
                match sender.send(&phone.token, &push).await {
                    Ok(()) => true,
                    Err(SendError::Unregistered) => {
                        if let Err(error) = self.repo.forget(&phone.token).await {
                            tracing::warn!(%error, "dropping a dead push token failed");
                        }
                        true
                    }
                    Err(SendError::Failed(error)) => {
                        tracing::warn!(%error, user.id = phone.user_id, "push not sent");
                        false
                    }
                }
            }
        }))
        .await;
        sent.into_iter().all(|ok| ok)
    }
}
