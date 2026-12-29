use async_trait::async_trait;

use super::models::ChannelGrant;
use super::repository::PgServerRepo;
use crate::common::error::{ApiError, RepoError};

#[async_trait]
pub trait ChannelGrants: Send + Sync {
    async fn channel_grant(
        &self,
        user_id: i64,
        channel_id: i64,
    ) -> Result<Option<ChannelGrant>, RepoError>;
}

#[async_trait]
impl ChannelGrants for PgServerRepo {
    async fn channel_grant(
        &self,
        user_id: i64,
        channel_id: i64,
    ) -> Result<Option<ChannelGrant>, RepoError> {
        Self::channel_grant(self, user_id, channel_id).await
    }
}

pub fn require_post(grant: &ChannelGrant) -> Result<(), ApiError> {
    if grant.can_post {
        return Ok(());
    }
    Err(ApiError::forbidden(
        "channel_read_only",
        "You can read this channel but not post in it",
    ))
}
