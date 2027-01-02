use std::{sync::Arc, time::Duration};

use bytes::Bytes;
use tokio::sync::Semaphore;

use super::image::{self, IMAGE_CONTENT_TYPE, ProfileImage};
use super::models::hex;
use crate::common::error::ApiError;
use crate::common::storage::FileStore;
use crate::common::upload::{UploadSlot, UploadSlots};

const IMAGE_URL_TTL: Duration = Duration::from_secs(5 * 60);
const IMAGE_UPLOADS_IN_FLIGHT: usize = 16;
const IMAGE_UPLOADS_PER_USER: usize = 2;
const IMAGES_PROCESSING: usize = 2;

#[derive(Clone, Copy)]
pub enum ImageOwner {
    User(i64),
    Server(i64),
}

impl ImageOwner {
    fn key(self, kind: ProfileImage, hash: &str, width: u32) -> String {
        match self {
            Self::User(id) => kind.key(id, hash, width),
            Self::Server(id) => format!("servers/{}", kind.key(id, hash, width)),
        }
    }
}

pub struct ImageStore {
    store: Arc<dyn FileStore>,
    image_slots: UploadSlots,
    processing: Arc<Semaphore>,
}

impl ImageStore {
    pub fn new(store: Arc<dyn FileStore>) -> Self {
        Self {
            store,
            image_slots: UploadSlots::new(IMAGE_UPLOADS_IN_FLIGHT, IMAGE_UPLOADS_PER_USER),
            processing: Arc::new(Semaphore::new(IMAGES_PROCESSING)),
        }
    }

    // INVARIANT: take a slot before reading the upload body, so waiting uploads never pile up in memory.
    pub async fn slot(&self, me: i64) -> Result<UploadSlot, ApiError> {
        self.image_slots.acquire(me).await
    }

    pub async fn upload(
        &self,
        owner: ImageOwner,
        kind: ProfileImage,
        data: Bytes,
    ) -> Result<[u8; 32], ApiError> {
        let slot = Arc::clone(&self.processing)
            .acquire_owned()
            .await
            .expect("image semaphore is never closed");
        let processed = tokio::task::spawn_blocking(move || {
            let _slot = slot;
            image::process(kind, &data)
        })
        .await
        .map_err(anyhow::Error::from)??;

        // INVARIANT: every upload gets its own id, so cleanup of an old image can't hit the live one, even when the same image is uploaded twice.
        let hash = upload_id(&processed.hash);
        let hash_hex = hex(&hash);
        for (width, bytes) in processed.files {
            if let Err(err) = self
                .store
                .put_object(
                    &owner.key(kind, &hash_hex, width),
                    IMAGE_CONTENT_TYPE,
                    bytes,
                )
                .await
            {
                self.delete_files(owner, kind, &hash).await;
                return Err(err.into());
            }
        }

        Ok(hash)
    }

    pub async fn url(
        &self,
        owner: ImageOwner,
        kind: ProfileImage,
        hash: &str,
        width: u32,
    ) -> Result<String, ApiError> {
        Ok(self
            .store
            .view_url(&owner.key(kind, hash, width), IMAGE_URL_TTL)
            .await?)
    }

    pub async fn delete_files(&self, owner: ImageOwner, kind: ProfileImage, hash: &[u8]) {
        let hash_hex = hex(hash);
        for width in kind.widths() {
            if let Err(err) = self.store.delete(&owner.key(kind, &hash_hex, width)).await {
                tracing::warn!(error = %err, kind = kind.name(), "old image delete failed");
            }
        }
    }
}

fn upload_id(content_hash: &[u8; 32]) -> [u8; 32] {
    let nonce: [u8; 16] = rand::random();
    let mut h = blake3::Hasher::new();
    h.update(content_hash);
    h.update(&nonce);
    *h.finalize().as_bytes()
}
