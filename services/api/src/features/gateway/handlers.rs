use protocol::v1::{self, envelope::Payload};

use super::connection::Session;
use crate::app::AppState;
use crate::common::error::ApiError;
use crate::common::user_limits::{
    CALL_BOT, CALL_WATCH, CHANNEL_CHANGE, CHANNEL_HISTORY, CHANNEL_MESSAGE, CHANNEL_REACTION,
    CHANNEL_REACTORS, GROUP_CHANGE, P2P_SIGNAL, SEND_MESSAGE,
};
use crate::features::conversations::models::Conversation;
use crate::features::presence::service::update as presence_update;

pub async fn dispatch(
    state: &AppState,
    session: &Session,
    payload: Payload,
) -> Result<Payload, ApiError> {
    if session.is_bot && !allowed_for_bots(&payload) {
        return Err(ApiError::bad_request("not_for_bots", "bots can't do this"));
    }
    let me = session.user_id;
    let conversations = &state.conversations;
    let calls = &state.calls;
    match payload {
        Payload::Ping(_) => Ok(Payload::Pong(v1::Pong {})),
        Payload::OpenDm(req) => {
            let dm = conversations.open_dm(me, &req.username).await?;
            Ok(conversation_result(&dm))
        }
        Payload::ListConversations(_) => {
            let list = conversations.list(me).await?;
            Ok(Payload::Conversations(v1::Conversations {
                conversations: list.iter().map(Into::into).collect(),
            }))
        }
        Payload::SendMessage(req) => {
            state.user_limits.hit(SEND_MESSAGE, me).await?;
            let attachments: Vec<i64> = req.attachment_ids.iter().map(|&id| id as i64).collect();
            let message = state
                .messages
                .send(
                    me,
                    req.conversation_id as i64,
                    req.content,
                    &attachments,
                    req.reply_to as i64,
                    &req.nonce,
                )
                .await?;
            Ok(Payload::MessageAck(v1::MessageAck {
                nonce: req.nonce,
                message: Some((&message).into()),
            }))
        }
        Payload::GetHistory(req) => {
            let before = (req.before_id != 0).then_some(req.before_id as i64);
            let messages = state
                .messages
                .history(me, req.conversation_id as i64, before, req.limit)
                .await?;
            Ok(Payload::History(v1::History {
                messages: messages.iter().map(Into::into).collect(),
            }))
        }
        Payload::SendChannelMessage(req) => {
            state.user_limits.hit(CHANNEL_MESSAGE, me).await?;
            Ok(Payload::ChannelMessage(
                state.channel_messages.send(me, req).await?,
            ))
        }
        Payload::GetChannelHistory(req) => {
            state.user_limits.hit(CHANNEL_HISTORY, me).await?;
            Ok(Payload::ChannelHistory(
                state.channel_messages.history(me, req).await?,
            ))
        }
        Payload::EditChannelMessage(req) => {
            state.user_limits.hit(CHANNEL_CHANGE, me).await?;
            Ok(Payload::ChannelMessageUpdated(
                state.channel_messages.edit(me, req).await?,
            ))
        }
        Payload::DeleteChannelMessage(req) => {
            state.user_limits.hit(CHANNEL_CHANGE, me).await?;
            Ok(Payload::ChannelMessageDeleted(
                state.channel_messages.delete(me, req).await?,
            ))
        }
        Payload::AddChannelReaction(r) => {
            react_in_channel(state, me, (r.channel_id, r.message_id), r.emoji, true).await
        }
        Payload::RemoveChannelReaction(r) => {
            react_in_channel(state, me, (r.channel_id, r.message_id), r.emoji, false).await
        }
        Payload::GetChannelReactors(req) => {
            state.user_limits.hit(CHANNEL_REACTORS, me).await?;
            Ok(reactors_result(
                state.channel_messages.reactors(me, req).await?,
            ))
        }
        Payload::Sync(req) => {
            let r = state
                .messages
                .sync(me, req.conversation_id as i64, req.after_seq as i64)
                .await?;
            Ok(Payload::SyncResult(v1::SyncResult {
                messages: r.messages.iter().map(Into::into).collect(),
                complete: r.complete,
                edited: r.edited.iter().map(Into::into).collect(),
                deleted_ids: r.deleted_ids.iter().map(|id| *id as u64).collect(),
                last_seq: r.last_seq as u64,
            }))
        }
        Payload::EditMessage(req) => {
            let (conversation, message) = (req.conversation_id as i64, req.message_id as i64);
            let (message, seq) = state
                .messages
                .edit(me, conversation, message, req.content)
                .await?;
            Ok(Payload::EditMessageAck(v1::EditMessageAck {
                message: Some((&message).into()),
                seq: seq as u64,
            }))
        }
        Payload::DeleteMessage(req) => {
            let (conversation, message) = (req.conversation_id as i64, req.message_id as i64);
            let seq = state.messages.delete(me, conversation, message).await?;
            Ok(Payload::DeleteMessageAck(v1::DeleteMessageAck {
                conversation_id: req.conversation_id,
                message_id: req.message_id,
                seq: seq.unwrap_or(0) as u64,
            }))
        }
        Payload::AddReaction(r) => {
            react(state, me, r.conversation_id, r.message_id, &r.emoji, true).await
        }
        Payload::RemoveReaction(r) => {
            react(state, me, r.conversation_id, r.message_id, &r.emoji, false).await
        }
        Payload::GetReactors(req) => {
            let (conversation, message) = (req.conversation_id as i64, req.message_id as i64);
            let ids = state
                .messages
                .reactors(me, conversation, message, &req.emoji)
                .await?;
            Ok(reactors_result(ids))
        }
        Payload::CreateGroup(req) => {
            state.user_limits.hit(GROUP_CHANGE, me).await?;
            let group = conversations
                .create_group(me, &req.name, &req.usernames, &req.nonce)
                .await?;
            Ok(conversation_result(&group))
        }
        Payload::AddMember(req) => {
            state.user_limits.hit(GROUP_CHANGE, me).await?;
            let group = conversations
                .add_member(me, req.conversation_id as i64, &req.username)
                .await?;
            Ok(conversation_result(&group))
        }
        Payload::LeaveGroup(req) => {
            state.user_limits.hit(GROUP_CHANGE, me).await?;
            conversations
                .leave_group(me, req.conversation_id as i64)
                .await?;
            Ok(Payload::Conversation(v1::ConversationResult {
                conversation: None,
            }))
        }
        Payload::RenameGroup(req) => {
            state.user_limits.hit(GROUP_CHANGE, me).await?;
            let group = conversations
                .rename_group(me, req.conversation_id as i64, &req.name)
                .await?;
            Ok(conversation_result(&group))
        }
        Payload::MarkRead(req) => {
            let read = conversations
                .mark_read(me, req.conversation_id as i64, req.seq as i64)
                .await?;
            Ok(Payload::ReadStateUpdated(v1::ReadStateUpdated {
                conversation_id: req.conversation_id,
                last_read_seq: read.last_read_seq as u64,
                unread_count: read.unread_count,
            }))
        }
        Payload::SetIdle(req) => {
            state
                .presence
                .set_idle(me, session.connection_id, req.idle)
                .await;
            Ok(Payload::Pong(v1::Pong {}))
        }
        Payload::GetPresence(req) => {
            let ids: Vec<i64> = req.user_ids.iter().map(|&id| id as i64).collect();
            let found = state.presence.get(me, &ids).await?;
            Ok(Payload::Presences(v1::Presences {
                presences: found
                    .into_iter()
                    .map(|(id, status)| presence_update(id, status))
                    .collect(),
            }))
        }
        Payload::SetActivity(req) => super::activity::set(state, session, req).await,
        Payload::GetActivities(req) => super::activity::get(state, session, req).await,
        Payload::JoinFriendCall(req) => super::activity::join(state, session, req).await,
        Payload::CallStart(req) => call_result(calls.start(me, req.conversation_id as i64).await),
        Payload::CallAccept(req) => call_result(calls.accept(me, req.call_id as i64).await),
        Payload::CallDecline(req) => call_result(calls.decline(me, req.call_id as i64).await),
        Payload::CallJoin(req) => {
            let (call, sdp_answer) = calls
                .join(
                    me,
                    session.device_id,
                    session.connection_id,
                    req.call_id as i64,
                    req.sdp_offer,
                )
                .await?;
            Ok(Payload::CallJoined(v1::CallJoined {
                call: Some((&call).into()),
                sdp_answer,
            }))
        }
        Payload::CallScreenShare(req) => call_result(
            calls
                .screen_share(
                    me,
                    session.connection_id,
                    req.call_id as i64,
                    req.sharing,
                    req.controllable,
                    req.laser,
                )
                .await,
        ),
        Payload::CallControl(req) => call_control(state, session, req).await,
        Payload::CallWatch(req) => {
            state.user_limits.hit(CALL_WATCH, me).await?;
            call_watch(state, session, req).await
        }
        Payload::CallP2p(req) => call_p2p(state, session, req).await,
        Payload::CallP2pSignal(req) => {
            state.user_limits.hit(P2P_SIGNAL, session.user_id).await?;
            call_result(
                state
                    .calls
                    .p2p_signal(session.user_id, session.connection_id, req)
                    .await,
            )
        }
        Payload::CallAddBot(req) => {
            state.user_limits.hit(CALL_BOT, me).await?;
            let bot = state.bots.owned(me, req.bot_id as i64).await?;
            call_result(
                calls
                    .add_bot(
                        me,
                        session.connection_id,
                        req.call_id as i64,
                        bot.id,
                        bot.name,
                    )
                    .await,
            )
        }
        Payload::CallRemoveBot(req) => call_result(
            calls
                .remove_bot(
                    me,
                    session.connection_id,
                    req.call_id as i64,
                    req.bot_id as i64,
                )
                .await,
        ),
        Payload::CallLeave(req) => call_result(
            calls
                .leave(me, session.connection_id, req.call_id as i64)
                .await,
        ),
        Payload::Authenticate(_) => Err(ApiError::bad_request(
            "already_authenticated",
            "already authenticated",
        )),
        _ => Err(ApiError::bad_request(
            "not_implemented",
            "request type not implemented yet",
        )),
    }
}

fn allowed_for_bots(payload: &Payload) -> bool {
    matches!(
        payload,
        Payload::Ping(_)
            | Payload::SendChannelMessage(_)
            | Payload::GetChannelHistory(_)
            | Payload::CallJoin(_)
            | Payload::CallLeave(_)
    )
}

async fn react(
    state: &AppState,
    me: i64,
    conversation_id: u64,
    message_id: u64,
    emoji: &str,
    add: bool,
) -> Result<Payload, ApiError> {
    let (reactions, seq) = state
        .messages
        .react(me, conversation_id as i64, message_id as i64, emoji, add)
        .await?;
    Ok(Payload::ReactionAck(v1::ReactionAck {
        conversation_id,
        message_id,
        seq: seq as u64,
        reactions: reactions.iter().map(Into::into).collect(),
    }))
}

async fn react_in_channel(
    state: &AppState,
    me: i64,
    at: (u64, u64),
    emoji: String,
    add: bool,
) -> Result<Payload, ApiError> {
    state.user_limits.hit(CHANNEL_REACTION, me).await?;
    let updated = state.channel_messages.react(me, at, emoji, add).await?;
    Ok(Payload::ChannelReactionUpdated(updated))
}

fn reactors_result(ids: Vec<i64>) -> Payload {
    Payload::Reactors(v1::Reactors {
        user_ids: ids.into_iter().map(|id| id as u64).collect(),
    })
}

fn conversation_result(conversation: &Conversation) -> Payload {
    Payload::Conversation(v1::ConversationResult {
        conversation: Some(conversation.into()),
    })
}

async fn call_control(
    state: &AppState,
    session: &Session,
    req: v1::CallControl,
) -> Result<Payload, ApiError> {
    use crate::features::calls::models::ControlAction;
    use v1::CallControlAction as A;
    let user = req.user_id as i64;
    let action = match A::try_from(req.action).unwrap_or(A::Unspecified) {
        A::Request => ControlAction::Request { host_id: user },
        A::Grant => ControlAction::Grant {
            viewer_id: user,
            request_id: req.request_id as i64,
        },
        A::Deny => ControlAction::Deny {
            viewer_id: user,
            request_id: req.request_id as i64,
        },
        A::Revoke => ControlAction::Revoke,
        A::Unspecified => {
            return Err(ApiError::bad_request(
                "bad_request",
                "unknown control action",
            ));
        }
    };
    call_result(
        state
            .calls
            .control(
                session.user_id,
                session.connection_id,
                req.call_id as i64,
                action,
            )
            .await,
    )
}

async fn call_watch(
    state: &AppState,
    session: &Session,
    req: v1::CallWatch,
) -> Result<Payload, ApiError> {
    use crate::features::calls::models::WatchAction;
    use v1::WatchAction as A;
    let position_ms = req.position_ms;
    let action = match A::try_from(req.action).unwrap_or(A::Unspecified) {
        A::Load => WatchAction::Load {
            video_id: req.video_id,
            position_ms,
        },
        A::Play => WatchAction::Play { position_ms },
        A::Pause => WatchAction::Pause { position_ms },
        A::Seek => WatchAction::Seek { position_ms },
        A::Stop => WatchAction::Stop,
        A::Unspecified => {
            return Err(ApiError::bad_request("bad_request", "unknown watch action"));
        }
    };
    call_result(
        state
            .calls
            .watch(
                session.user_id,
                session.connection_id,
                req.call_id as i64,
                action,
            )
            .await,
    )
}

async fn call_p2p(
    state: &AppState,
    session: &Session,
    req: v1::CallP2p,
) -> Result<Payload, ApiError> {
    use crate::features::calls::models::P2pAction;
    use v1::CallP2pAction as A;
    let request_id = req.request_id as i64;
    let action = match A::try_from(req.action).unwrap_or(A::Unspecified) {
        A::Request => P2pAction::Request,
        A::Accept => P2pAction::Accept { request_id },
        A::Decline => P2pAction::Decline { request_id },
        A::Stop => P2pAction::Stop { request_id },
        A::Unspecified => {
            return Err(ApiError::bad_request(
                "bad_request",
                "unknown peer-to-peer action",
            ));
        }
    };
    call_result(
        state
            .calls
            .p2p(
                session.user_id,
                session.connection_id,
                req.call_id as i64,
                action,
            )
            .await,
    )
}

fn call_result(
    call: Result<crate::features::calls::models::Call, ApiError>,
) -> Result<Payload, ApiError> {
    Ok(Payload::CallResult(v1::CallResult {
        call: Some((&call?).into()),
    }))
}
