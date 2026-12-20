use std::collections::HashSet;

use super::models::FriendshipStatus;
use super::repository::FriendRepo;
use crate::common::error::ApiError;
use crate::features::conversations::repository::ConversationRepo;
use crate::features::safety::repository::BlockRepo;

pub async fn audience(
    friends: &dyn FriendRepo,
    conversations: &dyn ConversationRepo,
    blocks: &dyn BlockRepo,
    user_id: i64,
) -> Result<HashSet<i64>, ApiError> {
    let mut ids: HashSet<i64> = friends
        .list_for_user(user_id)
        .await?
        .iter()
        .filter(|row| row.status == FriendshipStatus::Accepted)
        .map(|row| row.other(user_id))
        .collect();
    for conv in conversations.list_for_user(user_id).await? {
        ids.extend(conv.member_ids);
    }
    ids.remove(&user_id);
    // INVARIANT: a block hides presence and profile updates both ways, even in a shared group.
    for id in blocks.related(user_id).await? {
        ids.remove(&id);
    }
    Ok(ids)
}
