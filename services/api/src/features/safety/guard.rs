use super::models::blocked_dm;
use super::repository::BlockRepo;
use crate::common::error::ApiError;
use crate::features::conversations::models::{ConversationRecord, Kind};

// INVARIANT: every write into a DM (send, edit, react, upload, call) goes through this.
pub async fn check_dm(
    blocks: &dyn BlockRepo,
    me: i64,
    conversation: &ConversationRecord,
) -> Result<(), ApiError> {
    if conversation.kind == Kind::Dm
        && let Some(&other) = conversation.member_ids.iter().find(|id| **id != me)
    {
        check_pair(blocks, me, other, blocked_dm).await?;
    }
    Ok(())
}

// SAFETY: callers pass an error that doesn't say "blocked", so the other side can't tell.
pub async fn check_pair(
    blocks: &dyn BlockRepo,
    me: i64,
    other: i64,
    error: fn() -> ApiError,
) -> Result<(), ApiError> {
    if me != other && blocks.between(me, other).await? {
        return Err(error());
    }
    Ok(())
}
