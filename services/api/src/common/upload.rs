use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::body::Body;
use bytes::{Bytes, BytesMut};
use futures::StreamExt;
use tokio::sync::{OwnedSemaphorePermit, Semaphore};
use tokio::time::{Instant, timeout_at};

use super::error::ApiError;

const GRACE: Duration = Duration::from_secs(10);
const MIN_BYTES_PER_SECOND: u32 = 16 * 1024;

#[derive(Debug, PartialEq, Eq)]
pub enum BodyError {
    TooLarge,
    TooSlow,
    Broken,
}

impl BodyError {
    pub fn into_api(self, too_large: impl FnOnce() -> ApiError) -> ApiError {
        match self {
            Self::TooLarge => too_large(),
            Self::TooSlow => {
                ApiError::bad_request("upload_too_slow", "the upload was too slow, try again")
            }
            Self::Broken => ApiError::bad_request("upload_failed", "the upload was interrupted"),
        }
    }
}

pub async fn read_body(body: Body, limit: usize) -> Result<Bytes, BodyError> {
    let started = Instant::now();
    let mut stream = body.into_data_stream();
    let mut data = BytesMut::new();
    loop {
        let earned = Duration::from_secs(1).mul_f64(data.len() as f64) / MIN_BYTES_PER_SECOND;
        let Ok(next) = timeout_at(started + GRACE + earned, stream.next()).await else {
            return Err(BodyError::TooSlow);
        };
        match next {
            None => return Ok(data.freeze()),
            Some(Err(_)) => return Err(BodyError::Broken),
            Some(Ok(part)) if data.len() + part.len() > limit => return Err(BodyError::TooLarge),
            Some(Ok(part)) => data.extend_from_slice(&part),
        }
    }
}

pub struct UploadSlots {
    total: Arc<Semaphore>,
    per_user: usize,
    users: Arc<Mutex<HashMap<i64, usize>>>,
}

pub struct UploadSlot {
    _total: OwnedSemaphorePermit,
    _user: UserSlot,
}

struct UserSlot {
    user_id: i64,
    users: Arc<Mutex<HashMap<i64, usize>>>,
}

impl Drop for UserSlot {
    fn drop(&mut self) {
        let mut users = self.users.lock().expect("upload slots poisoned");
        if let Some(held) = users.get_mut(&self.user_id) {
            *held -= 1;
            if *held == 0 {
                users.remove(&self.user_id);
            }
        }
    }
}

impl UploadSlots {
    pub fn new(total: usize, per_user: usize) -> Self {
        Self {
            total: Arc::new(Semaphore::new(total)),
            per_user,
            users: Arc::default(),
        }
    }

    pub async fn acquire(&self, user_id: i64) -> Result<UploadSlot, ApiError> {
        let user = self.user_slot(user_id)?;
        let total = Arc::clone(&self.total)
            .acquire_owned()
            .await
            .expect("upload semaphore is never closed");
        Ok(UploadSlot {
            _total: total,
            _user: user,
        })
    }

    fn user_slot(&self, user_id: i64) -> Result<UserSlot, ApiError> {
        let mut users = self.users.lock().expect("upload slots poisoned");
        let held = users.entry(user_id).or_insert(0);
        if *held >= self.per_user {
            return Err(ApiError::TooManyRequests);
        }
        *held += 1;
        Ok(UserSlot {
            user_id,
            users: Arc::clone(&self.users),
        })
    }
}

#[cfg(test)]
mod tests {
    use std::convert::Infallible;

    use futures::stream;

    use super::*;

    fn dripping(every: Duration, part: usize, parts: usize) -> Body {
        Body::from_stream(stream::unfold(0, move |sent| async move {
            if sent == parts {
                return None;
            }
            tokio::time::sleep(every).await;
            Some((Ok::<_, Infallible>(vec![0u8; part]), sent + 1))
        }))
    }

    #[tokio::test(start_paused = true)]
    async fn a_dripping_upload_is_cut_off() {
        let started = Instant::now();
        let body = dripping(Duration::from_secs(1), 1, 10_000);
        assert_eq!(read_body(body, 10_000).await, Err(BodyError::TooSlow));
        assert!(started.elapsed() < Duration::from_secs(12));
    }

    #[tokio::test(start_paused = true)]
    async fn a_slow_but_steady_upload_finishes() {
        let body = dripping(Duration::from_secs(1), 32 * 1024, 60);
        let data = read_body(body, 8 * 1024 * 1024).await.unwrap();
        assert_eq!(data.len(), 60 * 32 * 1024);
    }

    #[tokio::test]
    async fn the_limit_is_exact() {
        assert!(read_body(Body::from(vec![0; 8]), 8).await.is_ok());
        assert_eq!(
            read_body(Body::from(vec![0; 9]), 8).await,
            Err(BodyError::TooLarge)
        );
    }

    #[tokio::test]
    async fn one_user_cannot_take_every_slot() {
        let slots = UploadSlots::new(3, 2);
        let first = slots.acquire(1).await.unwrap();
        let _second = slots.acquire(1).await.unwrap();
        assert!(slots.acquire(1).await.is_err());
        let _other = slots.acquire(2).await.unwrap();
        drop(first);
        assert!(slots.acquire(1).await.is_ok());
    }
}
