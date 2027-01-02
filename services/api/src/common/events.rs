use async_trait::async_trait;
use bytes::Bytes;
use futures::StreamExt;
use futures::stream::BoxStream;
use protocol::Message as _;
use protocol::v1::{Envelope, envelope::Payload};

#[macro_export]
macro_rules! notify {
    ($events:expr, $user_ids:expr, $payload:expr, $failure:literal) => {
        if let Err(error) = $events.push($user_ids, $payload).await {
            tracing::warn!(%error, $failure);
        }
    };
}

#[async_trait]
pub trait EventBus: Send + Sync {
    async fn push(&self, user_ids: &[i64], payload: Payload) -> anyhow::Result<()> {
        let envelope = Envelope {
            id: 0,
            payload: Some(payload),
        };
        self.publish_to_users(user_ids, envelope.encode_to_vec().into())
            .await
    }

    async fn publish_to_users(&self, user_ids: &[i64], payload: Bytes) -> anyhow::Result<()>;
    async fn subscribe_user(&self, user_id: i64) -> anyhow::Result<BoxStream<'static, Bytes>>;

    async fn publish_device_revoked(&self, _device_id: i64) -> anyhow::Result<()> {
        Ok(())
    }
    async fn subscribe_device_revoked(
        &self,
        _device_id: i64,
    ) -> anyhow::Result<BoxStream<'static, ()>> {
        Ok(futures::stream::pending().boxed())
    }
}

pub struct NatsEventBus {
    client: async_nats::Client,
}

impl NatsEventBus {
    pub async fn connect(url: &str) -> anyhow::Result<Self> {
        Ok(Self {
            client: common::nats::connect(url).await?,
        })
    }
}

fn user_subject(user_id: i64) -> String {
    format!("user.{user_id}")
}

fn device_revoked_subject(device_id: i64) -> String {
    format!("device.{device_id}.revoked")
}

#[async_trait]
impl EventBus for NatsEventBus {
    #[tracing::instrument(name = "nats publish", skip_all, err(Display), fields(otel.kind = "producer", messaging.system = "nats", users = user_ids.len()))]
    async fn publish_to_users(&self, user_ids: &[i64], payload: Bytes) -> anyhow::Result<()> {
        for id in user_ids {
            self.client
                .publish(user_subject(*id), payload.clone())
                .await?;
        }
        self.client.flush().await?;
        Ok(())
    }

    async fn subscribe_user(&self, user_id: i64) -> anyhow::Result<BoxStream<'static, Bytes>> {
        let sub = self.client.subscribe(user_subject(user_id)).await?;
        Ok(sub.map(|msg| msg.payload).boxed())
    }

    #[tracing::instrument(name = "nats publish", skip_all, err(Display), fields(otel.kind = "producer", messaging.system = "nats", device.id = device_id))]
    async fn publish_device_revoked(&self, device_id: i64) -> anyhow::Result<()> {
        self.client
            .publish(device_revoked_subject(device_id), Bytes::new())
            .await?;
        self.client.flush().await?;
        Ok(())
    }

    async fn subscribe_device_revoked(
        &self,
        device_id: i64,
    ) -> anyhow::Result<BoxStream<'static, ()>> {
        let sub = self
            .client
            .subscribe(device_revoked_subject(device_id))
            .await?;
        // INVARIANT: flush round-trips to the server, so the SUB is live before callers check the DB.
        self.client.flush().await?;
        Ok(sub.map(|_| ()).boxed())
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use std::sync::Mutex;

    use super::*;

    pub struct FakeEvents<T> {
        pub sent: Mutex<Vec<(i64, T)>>,
        record: fn(Payload) -> Option<T>,
    }

    impl<T> FakeEvents<T> {
        pub fn new(record: fn(Payload) -> Option<T>) -> Self {
            Self {
                sent: Mutex::default(),
                record,
            }
        }
    }

    #[async_trait]
    impl<T: Clone + Send> EventBus for FakeEvents<T> {
        async fn publish_to_users(&self, ids: &[i64], payload: Bytes) -> anyhow::Result<()> {
            if let Some(event) = Envelope::decode(payload)?.payload.and_then(self.record) {
                let mut sent = self.sent.lock().unwrap();
                sent.extend(ids.iter().map(|id| (*id, event.clone())));
            }
            Ok(())
        }
        async fn subscribe_user(&self, _: i64) -> anyhow::Result<BoxStream<'static, Bytes>> {
            unimplemented!()
        }
    }
}
