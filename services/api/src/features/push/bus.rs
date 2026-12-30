use std::hash::{BuildHasher, BuildHasherDefault, DefaultHasher};
use std::sync::Arc;

use async_trait::async_trait;
use bytes::Bytes;
use futures::stream::BoxStream;
use protocol::v1::{FriendState, envelope::Payload};
use tokio::sync::mpsc;

use super::models::{Event, conversation_tag, friend_request_tag};
use super::service::PushService;
use crate::common::events::EventBus;

const WORKERS: usize = 4;
const QUEUE_PER_WORKER: usize = 1024;

pub struct PushEventBus {
    inner: Arc<dyn EventBus>,
    workers: Vec<mpsc::Sender<Event>>,
}

impl PushEventBus {
    pub fn spawn(inner: Arc<dyn EventBus>, service: &Arc<PushService>) -> Self {
        let workers = (0..WORKERS)
            .map(|_| {
                let (tx, mut rx) = mpsc::channel(QUEUE_PER_WORKER);
                let service = service.clone();
                tokio::spawn(async move {
                    while let Some(event) = rx.recv().await {
                        service.deliver(event).await;
                    }
                });
                tx
            })
            .collect();
        Self { inner, workers }
    }

    // INVARIANT: one tag always uses one worker, so a newer push or a clear never overtakes an older one.
    fn enqueue(&self, event: Event) {
        let hash = BuildHasherDefault::<DefaultHasher>::default().hash_one(event.tag());
        let worker = &self.workers[hash as usize % self.workers.len()];
        if worker.try_send(event).is_err() {
            tracing::warn!("push queue full: notification dropped");
        }
    }
}

fn events(user_ids: &[i64], payload: &Payload) -> Vec<Event> {
    match payload {
        Payload::MessageCreated(created) => created
            .message
            .iter()
            .map(|message| Event::Message {
                to: user_ids
                    .iter()
                    .copied()
                    .filter(|id| *id != message.author_id as i64)
                    .collect(),
                message: message.clone(),
            })
            .collect(),
        Payload::ReadStateUpdated(read) if read.unread_count == 0 => {
            clear(user_ids, &conversation_tag(read.conversation_id))
        }
        Payload::FriendUpdated(update) => match &update.user {
            Some(from) if update.state() == FriendState::Incoming => user_ids
                .iter()
                .map(|to| Event::FriendRequest {
                    to: *to,
                    from: from.clone(),
                })
                .collect(),
            Some(from) => clear(user_ids, &friend_request_tag(from.id)),
            None => vec![],
        },
        _ => vec![],
    }
}

fn clear(user_ids: &[i64], tag: &str) -> Vec<Event> {
    user_ids
        .iter()
        .map(|id| Event::Clear {
            user_id: *id,
            tag: tag.to_owned(),
        })
        .collect()
}

#[async_trait]
impl EventBus for PushEventBus {
    async fn push(&self, user_ids: &[i64], payload: Payload) -> anyhow::Result<()> {
        for event in events(user_ids, &payload) {
            self.enqueue(event);
        }
        self.inner.push(user_ids, payload).await
    }

    async fn publish_to_users(&self, user_ids: &[i64], payload: Bytes) -> anyhow::Result<()> {
        self.inner.publish_to_users(user_ids, payload).await
    }

    async fn subscribe_user(&self, user_id: i64) -> anyhow::Result<BoxStream<'static, Bytes>> {
        self.inner.subscribe_user(user_id).await
    }

    async fn publish_device_revoked(&self, device_id: i64) -> anyhow::Result<()> {
        self.inner.publish_device_revoked(device_id).await
    }

    async fn subscribe_device_revoked(
        &self,
        device_id: i64,
    ) -> anyhow::Result<BoxStream<'static, ()>> {
        self.inner.subscribe_device_revoked(device_id).await
    }
}

#[cfg(test)]
mod tests {
    use protocol::v1::{FriendUpdated, Message, MessageCreated, ReadStateUpdated, User};

    use super::*;

    #[test]
    fn a_message_goes_to_everyone_but_its_author() {
        let payload = Payload::MessageCreated(MessageCreated {
            message: Some(Message {
                author_id: 1,
                ..Default::default()
            }),
        });
        let [Event::Message { to, .. }] = &events(&[1, 2, 3], &payload)[..] else {
            panic!("expected one message")
        };
        assert_eq!(to, &[2, 3]);
    }

    #[test]
    fn only_a_fully_read_chat_clears() {
        let read = |unread_count| {
            Payload::ReadStateUpdated(ReadStateUpdated {
                conversation_id: 9,
                unread_count,
                ..Default::default()
            })
        };
        assert_eq!(events(&[2], &read(1)), []);
        let cleared = Event::Clear {
            user_id: 2,
            tag: "conv:9".into(),
        };
        assert_eq!(events(&[2], &read(0)), [cleared]);
    }

    #[test]
    fn friend_requests_alert_and_answers_clear() {
        let update = |state: FriendState| {
            Payload::FriendUpdated(FriendUpdated {
                user: Some(User {
                    id: 5,
                    ..Default::default()
                }),
                state: state as i32,
            })
        };
        assert!(matches!(
            events(&[2], &update(FriendState::Incoming))[..],
            [Event::FriendRequest { to: 2, .. }]
        ));
        for state in [FriendState::Friend, FriendState::None] {
            assert!(matches!(
                events(&[2], &update(state))[..],
                [Event::Clear { user_id: 2, .. }]
            ));
        }
    }
}
