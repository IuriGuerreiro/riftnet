use super::models::{
    MAX_DISTINCT_REACTIONS, MAX_REACTORS, Message, ReactionCount, count_reactions, is_valid_emoji,
};
use super::repository::ReactionRepo;
use crate::common::error::{ApiError, RepoError};
use crate::features::attachments::service::AttachmentLinker;

pub struct ReactionChange {
    pub counts: Vec<ReactionCount>,
    pub changed: bool,
}

impl ReactionChange {
    pub fn count_of(&self, emoji: &str) -> u32 {
        self.counts
            .iter()
            .find(|c| c.emoji == emoji)
            .map_or(0, |c| c.count)
    }
}

pub fn check_emoji(emoji: &str) -> Result<(), ApiError> {
    if is_valid_emoji(emoji) {
        return Ok(());
    }
    Err(ApiError::bad_request("bad_emoji", "not an emoji"))
}

pub async fn change_reaction(
    reactions: &dyn ReactionRepo,
    me: i64,
    (conversation_id, message_id): (i64, i64),
    emoji: &str,
    add: bool,
) -> Result<ReactionChange, ApiError> {
    let before = reactions
        .for_messages(conversation_id, &[message_id])
        .await?;
    if add
        && !before.iter().any(|r| r.emoji == emoji)
        && count_reactions(&before, me).len() >= MAX_DISTINCT_REACTIONS
    {
        return Err(ApiError::bad_request(
            "too_many_reactions",
            "this message has too many different reactions",
        ));
    }
    let changed = if add {
        reactions
            .add(conversation_id, message_id, emoji, me)
            .await?
    } else {
        reactions
            .remove(conversation_id, message_id, emoji, me)
            .await?
    };
    let rows = reactions
        .for_messages(conversation_id, &[message_id])
        .await?;
    Ok(ReactionChange {
        counts: count_reactions(&rows, me),
        changed,
    })
}

pub async fn reactors(
    reactions: &dyn ReactionRepo,
    (conversation_id, message_id): (i64, i64),
    emoji: &str,
) -> Result<Vec<i64>, RepoError> {
    let rows = reactions
        .for_messages(conversation_id, &[message_id])
        .await?;
    Ok(rows
        .into_iter()
        .filter(|r| r.emoji == emoji)
        .map(|r| r.user_id)
        .take(MAX_REACTORS)
        .collect())
}

pub async fn present(
    reactions: &dyn ReactionRepo,
    attachments: &dyn AttachmentLinker,
    me: i64,
    conversation_id: i64,
    messages: &mut [Message],
) -> Result<(), RepoError> {
    sign_previews(attachments, messages).await;
    let ids: Vec<i64> = messages.iter().map(|m| m.id).collect();
    let rows = reactions.for_messages(conversation_id, &ids).await?;
    for m in messages.iter_mut() {
        m.reactions = count_reactions(rows.iter().filter(|r| r.message_id == m.id), me);
    }
    Ok(())
}

pub async fn sign_previews(attachments: &dyn AttachmentLinker, messages: &mut [Message]) {
    for m in messages.iter_mut().filter(|m| m.encryption == 0) {
        if m.attachments.iter().any(|a| a.is_media()) {
            attachments
                .sign_previews(m.conversation_id, &mut m.attachments)
                .await;
        }
    }
}

pub fn message_not_found() -> ApiError {
    ApiError::bad_request("message_not_found", "message not found")
}

pub fn not_your_message() -> ApiError {
    ApiError::bad_request("not_your_message", "you can only change your own messages")
}

pub fn bad_reply() -> ApiError {
    ApiError::bad_request(
        "bad_reply",
        "the replied-to message is not in this conversation",
    )
}
