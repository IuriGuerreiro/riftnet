use std::sync::Arc;

use common::snowflake::Snowflake;
use protocol::v1::{self, envelope::Payload};

use super::h264::H264;
use super::media::{MediaClient, MediaNotice};
use super::models::{
    Call, CallState, ControlAction, ControlError, EndReason, Guest, GuestError, JOIN_TIMEOUT,
    MAX_GUESTS, P2pAction, P2pError, Participant, RING_TIMEOUT, WatchAction, WatchError,
};
use super::proto::now_ms;
use super::store::{AddError, CallStore};
use crate::common::error::ApiError;
use crate::common::events::EventBus;
use crate::features::conversations::models::Kind;
use crate::features::conversations::repository::ConversationRepo;
use crate::features::safety::guard;
use crate::features::safety::repository::BlockRepo;
use crate::notify;

const MAX_SDP_BYTES: usize = 32 * 1024;

pub struct CallService {
    store: CallStore,
    conversations: Arc<dyn ConversationRepo>,
    blocks: Arc<dyn BlockRepo>,
    media: Arc<dyn MediaClient>,
    events: Arc<dyn EventBus>,
    ids: Arc<Snowflake>,
    h264: bool,
}

impl CallService {
    pub fn new(
        conversations: Arc<dyn ConversationRepo>,
        blocks: Arc<dyn BlockRepo>,
        media: Arc<dyn MediaClient>,
        events: Arc<dyn EventBus>,
        ids: Arc<Snowflake>,
        h264: bool,
    ) -> Self {
        Self {
            store: CallStore::default(),
            conversations,
            blocks,
            media,
            events,
            ids,
            h264,
        }
    }

    #[tracing::instrument(name = "calls.start", skip_all, fields(user.id = me, conversation.id = conversation_id))]
    pub async fn start(self: &Arc<Self>, me: i64, conversation_id: i64) -> Result<Call, ApiError> {
        let conversation = self
            .conversations
            .get_for_member(conversation_id, me)
            .await?
            .ok_or_else(ApiError::conversation_not_found)?;
        guard::check_dm(&*self.blocks, me, &conversation).await?;

        let call = Call {
            revision: 1,
            id: self.ids.next_id() as i64,
            conversation_id,
            caller_id: me,
            state: CallState::Ringing,
            member_ids: conversation.member_ids.clone(),
            guests: Vec::new(),
            participants: Vec::new(),
            control: None,
            watch: None,
            p2p: None,
        };
        let call = match self.store.insert_if_none(call) {
            Ok(new) => new,
            Err(existing_id) => return self.member_call(me, existing_id, false).await,
        };

        let current = self.conversations.get(conversation_id).await;
        if !matches!(&current, Ok(Some(group)) if group.member_ids == call.member_ids) {
            self.end(call.id, EndReason::Hangup).await;
            return Err(current.err().map_or_else(not_found, Into::into));
        }
        // INVARIANT: re-check, as a block between the first check and the insert can miss end_dm_call.
        if let Err(e) = guard::check_dm(&*self.blocks, me, &conversation).await {
            self.end(call.id, EndReason::Hangup).await;
            return Err(e);
        }
        let call = self
            .store
            .get(call.id)
            .filter(|call| call.member_ids.contains(&me))
            .ok_or_else(not_found)?;

        let others: Vec<i64> = call
            .member_ids
            .iter()
            .copied()
            .filter(|id| *id != me)
            .collect();
        self.push(
            &others,
            Payload::CallIncoming(v1::CallIncoming {
                call: Some((&call).into()),
            }),
        )
        .await;

        let this = Arc::clone(self);
        let call_id = call.id;
        tokio::spawn(async move {
            tokio::time::sleep(RING_TIMEOUT).await;
            this.end_if(call_id, EndReason::Missed, still_ringing).await;
        });

        Ok(call)
    }

    #[tracing::instrument(name = "calls.accept", skip_all, fields(user.id = me, call.id = call_id))]
    pub async fn accept(self: &Arc<Self>, me: i64, call_id: i64) -> Result<Call, ApiError> {
        self.member_call(me, call_id, true).await?;
        let (call, ()) = self
            .store
            .update(call_id, |c| {
                if c.member_ids.contains(&me) {
                    c.state = CallState::Active;
                }
            })
            .filter(|(c, _)| c.member_ids.contains(&me))
            .ok_or_else(not_found)?;
        self.push_updated(&call).await;

        let this = Arc::clone(self);
        tokio::spawn(async move {
            tokio::time::sleep(JOIN_TIMEOUT).await;
            this.end_if(call_id, EndReason::Hangup, |c| c.people_in_call() < 2)
                .await;
        });
        Ok(call)
    }

    #[tracing::instrument(name = "calls.decline", skip_all, fields(user.id = me, call.id = call_id))]
    pub async fn decline(&self, me: i64, call_id: i64) -> Result<Call, ApiError> {
        let call = self.member_call(me, call_id, false).await?;
        if call.caller_id != me {
            self.end_if(call_id, EndReason::Declined, |c| {
                c.member_ids.len() <= 2 && still_ringing(c) && c.member_ids.contains(&me)
            })
            .await;
        }
        Ok(call)
    }

    #[tracing::instrument(name = "calls.join", skip_all, fields(user.id = me, call.id = call_id))]
    pub async fn join(
        &self,
        me: i64,
        device_id: i64,
        connection_id: u64,
        call_id: i64,
        sdp_offer: String,
    ) -> Result<(Call, String), ApiError> {
        let call = self.member_call(me, call_id, true).await?;
        if call.participants.iter().any(|p| p.user_id == me) {
            return Err(already_in());
        }

        let h264 = if self.h264 {
            H264::offered(&sdp_offer)
        } else {
            H264::None
        };
        let (peer_id, answer) = self.media.join(call_id, me, sdp_offer).await.map_err(|e| {
            tracing::warn!(error = %e, "media join failed");
            ApiError::bad_request("media_unavailable", "could not connect to the media server")
        })?;

        let participant = Participant {
            user_id: me,
            device_id,
            connection_id,
            peer_id,
            sharing_screen: false,
            controllable: false,
            laser: false,
            share_id: 0,
            h264,
        };
        let activate = call.caller_id != me && !call.is_guest(me);
        let call = match self.store.add_participant(call_id, participant, activate) {
            Ok(call) => call,
            Err(e) => {
                let _ = self.media.leave(peer_id).await;
                return Err(match e {
                    AddError::AlreadyIn => already_in(),
                    AddError::NotFound => not_found(),
                });
            }
        };
        self.push_updated(&call).await;
        Ok((call, answer))
    }

    #[tracing::instrument(name = "calls.leave", skip_all, fields(user.id = me, call.id = call_id))]
    pub async fn leave(&self, me: i64, connection_id: u64, call_id: i64) -> Result<Call, ApiError> {
        let call = self.member_call(me, call_id, false).await?;
        if call.is_guest(me) {
            return self.remove_guest(call_id, me).await;
        }
        self.remove_connection(call_id, connection_id)
            .await
            .ok_or_else(not_found)
    }

    #[tracing::instrument(name = "calls.add_bot", skip_all, fields(user.id = me, call.id = call_id, bot.id = bot_id))]
    pub async fn add_bot(
        &self,
        me: i64,
        connection_id: u64,
        call_id: i64,
        bot_id: i64,
        name: String,
    ) -> Result<Call, ApiError> {
        self.member_call(me, call_id, true).await?;
        let guest = Guest {
            user_id: bot_id,
            name,
            added_by: me,
        };
        let (call, added) = self
            .store
            .update(call_id, |c| c.add_guest(connection_id, guest))
            .ok_or_else(not_found)?;
        added.map_err(guest_error)?;
        self.push_invite(bot_id, &call).await;
        self.push_updated(&call).await;
        Ok(call)
    }

    pub async fn repeat_invites(&self, bot_id: i64) {
        for call in self.store.invited(bot_id) {
            self.push_invite(bot_id, &call).await;
        }
    }

    async fn push_invite(&self, bot_id: i64, call: &Call) {
        let invite = Payload::CallIncoming(v1::CallIncoming {
            call: Some(call.into()),
        });
        self.push(&[bot_id], invite).await;
    }

    #[tracing::instrument(name = "calls.remove_bot", skip_all, fields(user.id = me, call.id = call_id, bot.id = bot_id))]
    pub async fn remove_bot(
        &self,
        me: i64,
        connection_id: u64,
        call_id: i64,
        bot_id: i64,
    ) -> Result<Call, ApiError> {
        let call = self.member_call(me, call_id, false).await?;
        if !call
            .participants
            .iter()
            .any(|p| p.connection_id == connection_id)
        {
            return Err(guest_error(GuestError::NotJoined));
        }
        self.remove_guest(call_id, bot_id).await
    }

    async fn remove_guest(&self, call_id: i64, bot_id: i64) -> Result<Call, ApiError> {
        let (call, (user_ids, participants)) = self
            .store
            .update(call_id, |c| {
                let taken = c.take_guests(|g| g.user_id == bot_id);
                c.settle();
                taken
            })
            .ok_or_else(not_found)?;
        for p in participants {
            let _ = self.media.leave(p.peer_id).await;
        }
        self.push_ended(&call, &user_ids, EndReason::Hangup).await;
        self.push_updated(&call).await;
        Ok(call)
    }

    #[tracing::instrument(name = "calls.screen_share", skip_all, fields(user.id = me, call.id = call_id, sharing))]
    pub async fn screen_share(
        &self,
        me: i64,
        connection_id: u64,
        call_id: i64,
        sharing: bool,
        controllable: bool,
        laser: bool,
    ) -> Result<Call, ApiError> {
        let call = self.member_call(me, call_id, true).await?;
        if !call
            .participants
            .iter()
            .any(|p| p.connection_id == connection_id)
        {
            return Err(ApiError::bad_request(
                "not_joined",
                "this connection is not in the call",
            ));
        }
        let new_share = self.ids.next_id() as i64;
        let (call, ()) = self
            .store
            .update(call_id, |c| {
                if sharing
                    && (c.watch.is_some()
                        || c.participants
                            .iter()
                            .any(|p| p.sharing_screen && p.connection_id != connection_id))
                {
                    return;
                }
                for p in c
                    .participants
                    .iter_mut()
                    .filter(|p| p.connection_id == connection_id)
                {
                    if !sharing {
                        p.share_id = 0;
                    } else if !p.sharing_screen {
                        p.share_id = new_share;
                    }
                    p.sharing_screen = sharing;
                    p.controllable = sharing && controllable;
                    p.laser = sharing && laser;
                }
                c.settle();
            })
            .ok_or_else(not_found)?;
        if !call
            .participants
            .iter()
            .any(|p| p.connection_id == connection_id && p.sharing_screen == sharing)
        {
            let message = if call.watch.is_some() {
                "Stop watching together before sharing your screen"
            } else {
                "Another participant is already sharing their screen"
            };
            return Err(ApiError::bad_request("screen_share_unavailable", message));
        }
        self.push_updated(&call).await;
        Ok(call)
    }

    #[tracing::instrument(name = "calls.control", skip_all, fields(user.id = me, call.id = call_id, ?action))]
    pub async fn control(
        &self,
        me: i64,
        connection_id: u64,
        call_id: i64,
        action: ControlAction,
    ) -> Result<Call, ApiError> {
        self.member_call(me, call_id, true).await?;
        let new_id = self.ids.next_id() as i64;
        let (call, result) = self
            .store
            .update(call_id, |c| {
                c.apply_control(me, connection_id, action, new_id)
            })
            .ok_or_else(not_found)?;
        result.map_err(control_error)?;
        self.push_updated(&call).await;
        Ok(call)
    }

    #[tracing::instrument(name = "calls.watch", skip_all, fields(user.id = me, call.id = call_id))]
    pub async fn watch(
        &self,
        me: i64,
        connection_id: u64,
        call_id: i64,
        action: WatchAction,
    ) -> Result<Call, ApiError> {
        self.member_call(me, call_id, true).await?;
        let (call, result) = self
            .store
            .update(call_id, |c| {
                let id = self.ids.next_id() as i64;
                c.apply_watch(me, connection_id, action, id, now_ms())
            })
            .ok_or_else(not_found)?;
        result.map_err(watch_error)?;
        self.push_updated(&call).await;
        Ok(call)
    }

    #[tracing::instrument(name = "calls.p2p", skip_all, fields(user.id = me, call.id = call_id, ?action))]
    pub async fn p2p(
        &self,
        me: i64,
        connection_id: u64,
        call_id: i64,
        action: P2pAction,
    ) -> Result<Call, ApiError> {
        let agreeing = matches!(action, P2pAction::Request | P2pAction::Accept { .. });
        let call = self.member_call(me, call_id, agreeing).await?;
        if agreeing {
            self.conversations
                .get(call.conversation_id)
                .await?
                .filter(|c| c.kind == Kind::Dm)
                .ok_or_else(|| p2p_error(P2pError::NotAvailable))?;
        }
        let new_id = self.ids.next_id() as i64;
        let (call, result) = self
            .store
            .update(call_id, |c| c.apply_p2p(me, connection_id, action, new_id))
            .ok_or_else(not_found)?;
        result.map_err(p2p_error)?;
        self.push_updated(&call).await;
        Ok(call)
    }

    #[tracing::instrument(name = "calls.p2p_signal", skip_all, fields(user.id = me, call.id = signal.call_id))]
    pub async fn p2p_signal(
        &self,
        me: i64,
        connection_id: u64,
        signal: v1::CallP2pSignal,
    ) -> Result<Call, ApiError> {
        if signal.sdp.len() > MAX_SDP_BYTES {
            return Err(ApiError::bad_request("bad_request", "SDP is too large"));
        }
        let call = self.member_call(me, signal.call_id as i64, true).await?;
        let partner = call
            .p2p_partner(me, connection_id, signal.request_id as i64)
            .map_err(p2p_error)?;
        self.push(&[partner], Payload::CallP2pSignal(signal)).await;
        Ok(call)
    }

    pub async fn connection_closed(&self, connection_id: u64) {
        for id in self
            .store
            .participant_calls(|p| p.connection_id == connection_id)
        {
            self.remove_connection(id, connection_id).await;
        }
    }

    pub async fn media_notice(&self, notice: MediaNotice) {
        match notice {
            MediaNotice::PeerGone { peer_id } => {
                tracing::info!(peer_id, "media peer lost");
                for id in self.store.participant_calls(|p| p.peer_id == peer_id) {
                    self.remove_where(id, |p| p.peer_id == peer_id).await;
                }
            }
            MediaNotice::RouteFailed { room_id, grant_id } => {
                tracing::warn!(call.id = room_id, grant_id, "share play input route failed");
                let clear = move |c: &mut Call| {
                    if c.control
                        .is_some_and(|k| k.granted && k.grant_id == grant_id)
                    {
                        c.control = None;
                    }
                };
                if let Some((call, ())) = self.store.update(room_id, clear) {
                    self.push_updated(&call).await;
                }
            }
        }
    }

    pub async fn member_left(&self, conversation_id: i64, user_id: i64) {
        let Some((call, gone)) = self.store.withdraw_member(conversation_id, user_id) else {
            return;
        };
        for peer_id in gone.peer_ids {
            if let Err(error) = self.media.leave(peer_id).await {
                tracing::warn!(%error, peer_id, "call peer removal failed");
            }
        }

        self.push_ended(&call, &gone.user_ids, EndReason::Hangup)
            .await;
        self.end_if(call.id, EndReason::Hangup, |c| {
            c.member_ids.len() < 2
                || (still_ringing(c) && !c.member_ids.contains(&c.caller_id))
                || (gone.left_call && c.state == CallState::Active && c.people_in_call() < 2)
        })
        .await;
        self.push_updated(&call).await;
    }

    pub(crate) async fn remove_connection(&self, call_id: i64, connection_id: u64) -> Option<Call> {
        self.remove_where(call_id, |p| p.connection_id == connection_id)
            .await
    }

    async fn remove_where(
        &self,
        call_id: i64,
        gone: impl Fn(&Participant) -> bool,
    ) -> Option<Call> {
        let (call, peers) = self.store.update(call_id, |c| {
            let peers = c
                .participants
                .extract_if(.., |p| gone(p))
                .map(|p| p.peer_id)
                .collect::<Vec<_>>();
            c.settle();
            peers
        })?;
        for peer_id in peers {
            let _ = self.media.leave(peer_id).await;
        }
        let people = call.people_in_call();
        if people == 0 || (call.state == CallState::Active && people < 2) {
            self.end(call_id, EndReason::Hangup).await;
        } else {
            self.push_updated(&call).await;
        }
        Some(call)
    }

    async fn end(&self, call_id: i64, reason: EndReason) {
        self.end_if(call_id, reason, |_| true).await;
    }

    async fn end_if(&self, call_id: i64, reason: EndReason, condition: impl FnOnce(&Call) -> bool) {
        let Some(call) = self.store.remove_if(call_id, condition) else {
            return;
        };
        for p in &call.participants {
            let _ = self.media.leave(p.peer_id).await;
        }
        let _ = self.media.route(call_id, u64::MAX, None).await;
        tracing::info!(call.id = call_id, ?reason, "call ended");
        self.push_ended(&call, &call.audience(), reason).await;
    }

    async fn push_ended(&self, call: &Call, user_ids: &[i64], reason: EndReason) {
        let ended = v1::CallEnded {
            call_id: call.id as u64,
            conversation_id: call.conversation_id as u64,
            reason: reason as i32,
        };
        self.push(user_ids, Payload::CallEnded(ended)).await;
    }

    pub async fn friend_call(&self, me: i64, friend: i64) -> Result<Call, ApiError> {
        let id = self
            .store
            .participant_calls(|p| p.user_id == friend)
            .into_iter()
            .max()
            .ok_or_else(not_found)?;
        self.member_call(friend, id, false).await?;
        self.member_call(me, id, false).await
    }

    pub fn is_streaming(&self, user_id: i64, connection_id: u64) -> bool {
        !self
            .store
            .participant_calls(|p| {
                p.user_id == user_id && p.connection_id == connection_id && p.sharing_screen
            })
            .is_empty()
    }

    pub async fn end_dm_call(&self, a: i64, b: i64) {
        for (id, conversation_id) in self.store.between(a, b) {
            if matches!(self.conversations.get(conversation_id).await, Ok(Some(c)) if c.kind == Kind::Dm)
            {
                self.end(id, EndReason::Hangup).await;
            }
        }
    }

    // INVARIANT: leave, decline and friend_call skip the block check, so anyone can exit a call.
    async fn member_call(
        &self,
        me: i64,
        call_id: i64,
        check_block: bool,
    ) -> Result<Call, ApiError> {
        let call = self
            .store
            .get(call_id)
            .filter(|c| c.can_enter(me))
            .ok_or_else(not_found)?;
        if call.is_guest(me) {
            return Ok(call);
        }
        let conversation = self
            .conversations
            .get(call.conversation_id)
            .await?
            .filter(|c| c.member_ids.contains(&me))
            .ok_or_else(not_found)?;
        if check_block {
            guard::check_dm(&*self.blocks, me, &conversation).await?;
        }
        Ok(call)
    }

    async fn push_updated(&self, call: &Call) {
        let Some(call) = self.store.get(call.id) else {
            return;
        };
        if let Err(e) = self
            .media
            .route(call.id, call.revision, call.control_route())
            .await
        {
            tracing::warn!(error = %e, "share play route update failed");
        }
        let payload = Payload::CallUpdated(v1::CallUpdated {
            call: Some((&call).into()),
        });
        self.push(&call.audience(), payload).await;
    }

    async fn push(&self, user_ids: &[i64], payload: Payload) {
        notify!(self.events, user_ids, payload, "call push failed");
    }
}

fn still_ringing(c: &Call) -> bool {
    c.state == CallState::Ringing
}

fn already_in() -> ApiError {
    ApiError::conflict(
        "already_in_call",
        "you're already in this call on another device",
    )
}

fn guest_error(e: GuestError) -> ApiError {
    match e {
        GuestError::NotJoined => {
            ApiError::bad_request("not_joined", "this connection is not in the call")
        }
        GuestError::TooMany => ApiError::conflict(
            "too_many_bots_in_call",
            format!("A call can have up to {MAX_GUESTS} bots"),
        ),
    }
}

fn p2p_error(e: P2pError) -> ApiError {
    match e {
        P2pError::NotAvailable => ApiError::bad_request(
            "p2p_unavailable",
            "peer-to-peer needs a direct call with both people connected",
        ),
        P2pError::NotAllowed => {
            ApiError::bad_request("p2p_not_allowed", "this request is no longer open")
        }
    }
}

fn control_error(e: ControlError) -> ApiError {
    match e {
        ControlError::NotAvailable => ApiError::bad_request(
            "control_unavailable",
            "that screen can't be controlled right now",
        ),
        ControlError::Busy => {
            ApiError::conflict("control_busy", "someone else is already controlling")
        }
        ControlError::NotAllowed => {
            ApiError::bad_request("control_not_allowed", "you can't do that")
        }
    }
}

fn watch_error(e: WatchError) -> ApiError {
    match e {
        WatchError::NotJoined => {
            ApiError::bad_request("not_joined", "this connection is not in the call")
        }
        WatchError::NothingPlaying => {
            ApiError::bad_request("watch_not_active", "nothing is playing")
        }
        WatchError::LiveSeek => {
            ApiError::bad_request("watch_live_seek", "Live streams cannot seek")
        }
        WatchError::BadVideo => ApiError::bad_request("watch_bad_video", "Invalid video or stream"),
        WatchError::ScreenShared => ApiError::conflict(
            "watch_unavailable",
            "Stop the screen share before watching together",
        ),
    }
}

fn not_found() -> ApiError {
    ApiError::bad_request("call_not_found", "call not found")
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::time::Duration;

    use async_trait::async_trait;

    use super::*;
    use crate::common::events::tests::FakeEvents;
    use crate::features::conversations::tests::FakeConversations;

    const ALICE: i64 = 1;
    const BOB: i64 = 2;
    const EVE: i64 = 3;
    const DM: i64 = 100;

    #[derive(Default)]
    struct FakeMedia {
        next_peer: AtomicU64,
        left: Mutex<Vec<u64>>,
        routes: Mutex<Vec<RouteLog>>,
    }
    type RouteLog = (i64, Option<(u64, u64, u64)>);
    #[async_trait]
    impl MediaClient for FakeMedia {
        async fn join(&self, _: i64, _: i64, _: String) -> anyhow::Result<(u64, String)> {
            let peer = self.next_peer.fetch_add(1, Ordering::Relaxed) + 1;
            Ok((peer, "answer".into()))
        }
        async fn leave(&self, peer_id: u64) -> anyhow::Result<()> {
            self.left.lock().unwrap().push(peer_id);
            Ok(())
        }
        async fn route(
            &self,
            room: i64,
            _: u64,
            route: Option<(u64, u64, u64)>,
        ) -> anyhow::Result<()> {
            self.routes.lock().unwrap().push((room, route));
            Ok(())
        }
    }

    type Events = FakeEvents<&'static str>;

    fn kind(payload: Payload) -> Option<&'static str> {
        Some(match payload {
            Payload::CallIncoming(_) => "incoming",
            Payload::CallUpdated(_) => "updated",
            Payload::CallEnded(_) => "ended",
            Payload::CallP2pSignal(_) => "p2p_signal",
            _ => "other",
        })
    }

    fn setup() -> (Arc<CallService>, Arc<Events>, Arc<FakeMedia>) {
        setup_with_members(vec![ALICE, BOB])
    }

    fn setup_with_members(members: Vec<i64>) -> (Arc<CallService>, Arc<Events>, Arc<FakeMedia>) {
        setup_with(members, true)
    }

    fn setup_with(
        members: Vec<i64>,
        h264: bool,
    ) -> (Arc<CallService>, Arc<Events>, Arc<FakeMedia>) {
        let events = Arc::new(FakeEvents::new(kind));
        let media = Arc::new(FakeMedia::default());
        let svc = Arc::new(CallService::new(
            Arc::new(FakeConversations::dm(DM, members)),
            Arc::new(crate::features::safety::repository::MemoryBlockRepo::default()),
            media.clone(),
            events.clone(),
            Arc::new(Snowflake::new(1)),
            h264,
        ));
        (svc, events, media)
    }

    fn test_call() -> Call {
        Call {
            revision: 1,
            id: 1,
            conversation_id: DM,
            caller_id: ALICE,
            state: CallState::Ringing,
            member_ids: vec![ALICE, BOB],
            guests: Vec::new(),
            participants: Vec::new(),
            control: None,
            watch: None,
            p2p: None,
        }
    }

    fn pushes(events: &Events, user: i64) -> Vec<&'static str> {
        let sent = events.sent.lock().unwrap();
        sent.iter()
            .filter(|(u, _)| *u == user)
            .map(|(_, k)| *k)
            .collect()
    }

    #[tokio::test]
    async fn friend_call_requires_current_membership_and_actual_participation() {
        let (svc, _, _) = setup();
        let call = svc.start(ALICE, DM).await.unwrap();
        assert!(svc.friend_call(BOB, ALICE).await.is_err());
        svc.join(ALICE, 10, 100, call.id, "offer".into())
            .await
            .unwrap();
        assert_eq!(svc.friend_call(BOB, ALICE).await.unwrap().id, call.id);
        assert!(svc.friend_call(EVE, ALICE).await.is_err());
        assert!(!svc.is_streaming(ALICE, 100));
        svc.screen_share(ALICE, 100, call.id, true, false, false)
            .await
            .unwrap();
        assert!(svc.is_streaming(ALICE, 100));
        assert!(!svc.is_streaming(ALICE, 101));
        svc.screen_share(ALICE, 100, call.id, false, false, false)
            .await
            .unwrap();
        assert!(!svc.is_streaming(ALICE, 100));
        svc.connection_closed(100).await;
        assert!(svc.friend_call(BOB, ALICE).await.is_err());

        let (svc, _, _) = setup_with_members(vec![ALICE]);
        let call = svc.store.insert_if_none(test_call()).unwrap();
        svc.join(ALICE, 10, 100, call.id, "offer".into())
            .await
            .unwrap();
        assert!(
            svc.friend_call(BOB, ALICE).await.is_err(),
            "Stale call membership must not authorize discovery"
        );
    }

    #[tokio::test]
    async fn start_rings_the_other_member_only() {
        let (svc, events, _) = setup();
        let call = svc.start(ALICE, DM).await.unwrap();
        assert_eq!(call.state, CallState::Ringing);
        assert_eq!(pushes(&events, BOB), ["incoming"]);
        assert!(pushes(&events, ALICE).is_empty());
    }

    #[tokio::test]
    async fn starting_twice_returns_the_same_call() {
        let (svc, _, _) = setup();
        let a = svc.start(ALICE, DM).await.unwrap();
        let b = svc.start(BOB, DM).await.unwrap();
        assert_eq!(a.id, b.id);
    }

    #[tokio::test]
    async fn outsiders_cannot_start_or_join() {
        let (svc, _, _) = setup();
        assert!(svc.start(EVE, DM).await.is_err());
        let call = svc.start(ALICE, DM).await.unwrap();
        assert!(
            svc.join(EVE, 30, 30, call.id, "offer".into())
                .await
                .is_err()
        );
    }

    #[tokio::test]
    async fn stale_call_membership_does_not_authorize_accept() {
        let (svc, events, _) = setup_with_members(vec![ALICE]);
        let call = svc.store.insert_if_none(test_call()).unwrap();

        assert!(svc.accept(BOB, call.id).await.is_err());
        assert!(pushes(&events, ALICE).is_empty());
    }

    #[tokio::test(start_paused = true)]
    async fn answered_call_ends_when_nobody_connects() {
        let (svc, events, _) = setup();
        let call = svc.start(ALICE, DM).await.unwrap();
        svc.accept(BOB, call.id).await.unwrap();

        tokio::time::sleep(JOIN_TIMEOUT + Duration::from_secs(1)).await;

        assert!(svc.store.get(call.id).is_none());
        assert_eq!(pushes(&events, ALICE).last(), Some(&"ended"));
        assert_ne!(svc.start(ALICE, DM).await.unwrap().id, call.id);
    }

    #[tokio::test(start_paused = true)]
    async fn answered_call_stays_up_once_both_connect() {
        let (svc, _, _) = setup();
        let call = svc.start(ALICE, DM).await.unwrap();
        svc.accept(BOB, call.id).await.unwrap();
        for user in [ALICE, BOB] {
            svc.join(user, user, user as u64, call.id, "offer".into())
                .await
                .unwrap();
        }

        tokio::time::sleep(JOIN_TIMEOUT + Duration::from_secs(1)).await;

        assert!(svc.store.get(call.id).is_some());
    }

    #[tokio::test]
    async fn callee_joining_makes_it_active() {
        let (svc, _, _) = setup();
        let call = svc.start(ALICE, DM).await.unwrap();
        svc.join(ALICE, 10, 10, call.id, "offer".into())
            .await
            .unwrap();
        let (call, answer) = svc
            .join(BOB, 20, 20, call.id, "offer".into())
            .await
            .unwrap();
        assert_eq!(answer, "answer");
        assert_eq!(call.state, CallState::Active);
        assert_eq!(call.participant_user_ids(), [ALICE, BOB]);
    }

    #[tokio::test]
    async fn one_audio_device_per_user() {
        let (svc, _, media) = setup();
        let call = svc.start(ALICE, DM).await.unwrap();
        svc.join(BOB, 20, 20, call.id, "offer".into())
            .await
            .unwrap();
        let err = svc
            .join(BOB, 21, 21, call.id, "offer".into())
            .await
            .unwrap_err();
        assert_eq!(err.describe().1, "already_in_call");
        assert!(media.left.lock().unwrap().is_empty());
    }

    #[test]
    fn store_rejects_second_device_even_if_quick_check_passed() {
        let store = CallStore::default();
        let mut call = test_call();
        call.participants.clear();
        let call = store.insert_if_none(call).unwrap();
        let p = |device: i64| Participant {
            user_id: BOB,
            device_id: device,
            connection_id: device as u64,
            peer_id: 1,
            sharing_screen: false,
            controllable: false,
            laser: false,
            share_id: 0,
            h264: H264::None,
        };
        assert!(store.add_participant(call.id, p(20), true).is_ok());
        assert_eq!(
            store.add_participant(call.id, p(21), true).unwrap_err(),
            AddError::AlreadyIn
        );
    }

    #[tokio::test]
    async fn decline_after_accept_does_not_end_the_call() {
        let (svc, events, _) = setup();
        let call = svc.start(ALICE, DM).await.unwrap();
        svc.accept(BOB, call.id).await.unwrap();
        svc.decline(BOB, call.id).await.unwrap();
        assert!(!pushes(&events, ALICE).contains(&"ended"));
        assert!(svc.accept(BOB, call.id).await.is_ok());
    }

    #[tokio::test]
    async fn closing_another_tab_of_the_same_device_keeps_the_call() {
        let (svc, events, _) = setup();
        let call = svc.start(ALICE, DM).await.unwrap();
        svc.join(ALICE, 10, 100, call.id, "offer".into())
            .await
            .unwrap();
        svc.join(BOB, 20, 20, call.id, "offer".into())
            .await
            .unwrap();
        svc.connection_closed(101).await;
        assert!(!pushes(&events, BOB).contains(&"ended"));
        svc.connection_closed(100).await;
        assert_eq!(pushes(&events, BOB).last().unwrap(), &"ended");
    }

    #[tokio::test]
    async fn decline_ends_a_ringing_call() {
        let (svc, events, _) = setup();
        let call = svc.start(ALICE, DM).await.unwrap();
        svc.decline(BOB, call.id).await.unwrap();
        assert_eq!(pushes(&events, ALICE), ["ended"]);
        assert!(svc.accept(BOB, call.id).await.is_err());
    }

    #[tokio::test]
    async fn declining_a_group_call_leaves_it_available_to_other_members() {
        let (svc, events, _) = setup_with_members(vec![ALICE, BOB, EVE]);
        let call = svc.start(ALICE, DM).await.unwrap();
        svc.decline(BOB, call.id).await.unwrap();

        assert!(!pushes(&events, EVE).contains(&"ended"));
        assert!(svc.accept(EVE, call.id).await.is_ok());
    }

    #[tokio::test]
    async fn only_one_participant_can_share_at_a_time() {
        let (svc, _, _) = setup_with_members(vec![ALICE, BOB, EVE]);
        let call = svc.start(ALICE, DM).await.unwrap();
        for user in [ALICE, BOB, EVE] {
            svc.join(user, user, user as u64, call.id, "offer".into())
                .await
                .unwrap();
        }

        let (alice, bob) = tokio::join!(
            svc.screen_share(ALICE, ALICE as u64, call.id, true, false, false),
            svc.screen_share(BOB, BOB as u64, call.id, true, false, false),
        );
        assert_ne!(alice.is_ok(), bob.is_ok());
        let (sharer, next) = if alice.is_ok() {
            (ALICE, BOB)
        } else {
            (BOB, ALICE)
        };
        svc.screen_share(sharer, sharer as u64, call.id, false, false, false)
            .await
            .unwrap();
        assert!(
            svc.screen_share(next, next as u64, call.id, true, false, false)
                .await
                .is_ok()
        );
    }

    #[tokio::test]
    async fn watch_together_is_pushed_and_blocks_screen_share() {
        let (svc, events, _) = setup();
        let call = svc.start(ALICE, DM).await.unwrap();
        for user in [ALICE, BOB] {
            svc.join(user, user, user as u64, call.id, "offer".into())
                .await
                .unwrap();
        }
        let load = WatchAction::Load {
            video_id: "dQw4w9WgXcQ".into(),
            position_ms: 0,
        };
        assert!(
            svc.watch(EVE, 3, call.id, load.clone()).await.is_err(),
            "outsiders can't start a video"
        );
        let before = pushes(&events, BOB).len();
        let c = svc.watch(ALICE, 1, call.id, load.clone()).await.unwrap();
        assert!(c.watch.is_some());
        assert!(
            pushes(&events, BOB).len() > before,
            "everyone hears about it"
        );

        let err = svc
            .screen_share(BOB, 2, call.id, true, false, false)
            .await
            .unwrap_err();
        assert!(format!("{err:?}").contains("screen_share_unavailable"));

        let c = svc
            .watch(BOB, 2, call.id, WatchAction::Pause { position_ms: 1_000 })
            .await
            .unwrap();
        assert!(!c.watch.unwrap().playing);

        svc.watch(BOB, 2, call.id, WatchAction::Stop).await.unwrap();
        svc.screen_share(BOB, 2, call.id, true, false, false)
            .await
            .unwrap();
        assert!(
            svc.watch(ALICE, 1, call.id, load).await.is_err(),
            "can't start a video during a screen share"
        );
    }

    #[tokio::test]
    async fn hanging_up_ends_it_for_both_and_frees_media() {
        let (svc, events, media) = setup();
        let call = svc.start(ALICE, DM).await.unwrap();
        svc.join(ALICE, 10, 10, call.id, "offer".into())
            .await
            .unwrap();
        svc.join(BOB, 20, 20, call.id, "offer".into())
            .await
            .unwrap();

        svc.leave(BOB, 20, call.id).await.unwrap();
        assert_eq!(pushes(&events, ALICE).last().unwrap(), &"ended");
        assert_eq!(media.left.lock().unwrap().len(), 2);
    }

    #[tokio::test]
    async fn departing_member_loses_media_and_call_updates() {
        let (svc, events, media) = setup_with_members(vec![ALICE, BOB, EVE]);
        let call = svc.start(ALICE, DM).await.unwrap();
        for user in [ALICE, BOB, EVE] {
            svc.join(user, user, user as u64, call.id, "offer".into())
                .await
                .unwrap();
        }

        svc.member_left(DM, EVE).await;
        svc.member_left(DM, EVE).await;

        assert_eq!(*media.left.lock().unwrap(), [3]);
        assert_eq!(pushes(&events, EVE).last().unwrap(), &"ended");
        let departed_pushes = pushes(&events, EVE);
        let call = svc
            .screen_share(BOB, BOB as u64, call.id, true, false, false)
            .await
            .unwrap();
        assert_eq!(call.participant_user_ids(), [ALICE, BOB]);
        assert_eq!(pushes(&events, EVE), departed_pushes);
        assert_eq!(pushes(&events, BOB).last().unwrap(), &"updated");
    }

    #[tokio::test]
    async fn screen_share_is_pushed_and_cleared_on_leave() {
        let (svc, events, _) = setup();
        let call = svc.start(ALICE, DM).await.unwrap();
        svc.join(ALICE, 10, 10, call.id, "offer".into())
            .await
            .unwrap();
        svc.join(BOB, 20, 20, call.id, "offer".into())
            .await
            .unwrap();
        assert!(
            svc.screen_share(BOB, 21, call.id, true, false, false)
                .await
                .is_err()
        );

        let before = pushes(&events, BOB).len();
        let call = svc
            .screen_share(ALICE, 10, call.id, true, false, false)
            .await
            .unwrap();
        assert_eq!(call.sharing_user_ids(), [ALICE]);
        assert_eq!(pushes(&events, BOB).len(), before + 1);

        let call = svc
            .screen_share(ALICE, 10, call.id, false, false, false)
            .await
            .unwrap();
        assert!(call.sharing_user_ids().is_empty());
    }

    #[tokio::test]
    async fn caller_alone_while_ringing_stays_until_they_leave() {
        let (svc, events, _) = setup();
        let call = svc.start(ALICE, DM).await.unwrap();
        svc.join(ALICE, 10, 10, call.id, "offer".into())
            .await
            .unwrap();
        assert!(!pushes(&events, BOB).contains(&"ended"));

        svc.connection_closed(10).await;
        assert_eq!(pushes(&events, BOB).last().unwrap(), &"ended");
    }

    async fn share_play_call() -> (Arc<CallService>, Arc<FakeMedia>, i64) {
        let (svc, _, media) = setup_with_members(vec![ALICE, BOB, EVE]);
        let call = svc.start(ALICE, DM).await.unwrap();
        for (user, conn) in [(ALICE, 10), (BOB, 20), (EVE, 30)] {
            svc.join(user, conn as i64, conn, call.id, "offer".into())
                .await
                .unwrap();
        }
        svc.screen_share(ALICE, 10, call.id, true, true, false)
            .await
            .unwrap();
        (svc, media, call.id)
    }

    async fn grant_bob(svc: &CallService, id: i64) -> Call {
        svc.control(BOB, 20, id, ControlAction::Request { host_id: ALICE })
            .await
            .unwrap();
        svc.control(ALICE, 10, id, grant(svc, id)).await.unwrap()
    }

    fn grant(svc: &CallService, id: i64) -> ControlAction {
        let request_id = svc
            .store
            .get(id)
            .and_then(|c| c.control)
            .map_or(0, |k| k.request_id);
        ControlAction::Grant {
            viewer_id: BOB,
            request_id,
        }
    }

    fn last_route(media: &FakeMedia) -> Option<(u64, u64, u64)> {
        media.routes.lock().unwrap().last().unwrap().1
    }

    #[tokio::test]
    async fn share_play_request_grant_and_errors() {
        let (svc, media, id) = share_play_call().await;
        let err = svc.control(BOB, 20, id, grant(&svc, id)).await.unwrap_err();
        assert_eq!(err.describe().1, "control_not_allowed");
        let call = grant_bob(&svc, id).await;
        let control = call.control.unwrap();
        assert!(control.granted);
        assert_ne!(control.grant_id, 0);
        assert_eq!(
            last_route(&media),
            Some((2, 1, control.grant_id as u64)),
            "SFU relays Bob -> Alice only"
        );
        let err = svc
            .control(BOB, 20, id, ControlAction::Request { host_id: EVE })
            .await
            .unwrap_err();
        assert_eq!(err.describe().1, "control_unavailable");
    }

    #[tokio::test]
    async fn share_play_second_login_cannot_approve() {
        let (svc, _, id) = share_play_call().await;
        svc.control(BOB, 20, id, ControlAction::Request { host_id: ALICE })
            .await
            .unwrap();
        let err = svc
            .control(ALICE, 11, id, grant(&svc, id))
            .await
            .unwrap_err();
        assert_eq!(err.describe().1, "control_not_allowed");
        assert!(!svc.store.get(id).unwrap().control.unwrap().granted);
    }

    #[tokio::test]
    async fn share_play_needs_a_controllable_share() {
        let (svc, _, id) = share_play_call().await;
        svc.screen_share(ALICE, 10, id, true, false, false)
            .await
            .unwrap();
        let err = svc
            .control(BOB, 20, id, ControlAction::Request { host_id: ALICE })
            .await
            .unwrap_err();
        assert_eq!(err.describe().1, "control_unavailable");
    }

    #[tokio::test]
    async fn share_play_ends_when_share_stops() {
        let (svc, media, id) = share_play_call().await;
        grant_bob(&svc, id).await;
        let call = svc
            .screen_share(ALICE, 10, id, false, true, false)
            .await
            .unwrap();
        assert_eq!(call.control, None);
        assert_eq!(last_route(&media), None);
    }

    #[tokio::test]
    async fn share_play_active_grant_ends_when_viewer_disconnects_and_call_stays() {
        let (svc, media, id) = share_play_call().await;
        let first = grant_bob(&svc, id).await.control.unwrap();
        svc.connection_closed(20).await;

        let call = svc
            .store
            .get(id)
            .expect("call stays open with Alice and Eve");
        assert_eq!(call.participant_user_ids(), [ALICE, EVE]);
        assert_eq!(call.control, None);
        assert_eq!(last_route(&media), None, "SFU route cleared");

        let err = svc
            .control(ALICE, 10, id, grant(&svc, id))
            .await
            .unwrap_err();
        assert_eq!(err.describe().1, "control_not_allowed");
        svc.join(BOB, 21, 21, id, "offer".into()).await.unwrap();
        svc.control(BOB, 21, id, ControlAction::Request { host_id: ALICE })
            .await
            .unwrap();
        let again = svc
            .control(ALICE, 10, id, grant(&svc, id))
            .await
            .unwrap()
            .control
            .unwrap();
        assert_ne!(again.grant_id, first.grant_id);
    }

    #[tokio::test]
    async fn share_play_sfu_peer_loss_revokes() {
        let (svc, media, id) = share_play_call().await;
        grant_bob(&svc, id).await;
        svc.media_notice(MediaNotice::PeerGone { peer_id: 2 }).await;
        let call = svc.store.get(id).unwrap();
        assert_eq!(call.control, None);
        assert_eq!(call.participant_user_ids(), [ALICE, EVE]);
        assert_eq!(last_route(&media), None);
    }

    #[tokio::test]
    async fn share_play_route_failure_revokes() {
        let (svc, media, id) = share_play_call().await;
        grant_bob(&svc, id).await;
        let grant_id = svc.store.get(id).unwrap().control.unwrap().grant_id;
        svc.media_notice(MediaNotice::RouteFailed {
            room_id: id,
            grant_id,
        })
        .await;
        let call = svc.store.get(id).unwrap();
        assert_eq!(call.control, None);
        assert_eq!(call.participant_user_ids(), [ALICE, BOB, EVE]);
        assert_eq!(last_route(&media), None);
    }

    #[tokio::test]
    async fn share_play_stale_route_failure_keeps_the_newer_grant() {
        let (svc, _, id) = share_play_call().await;
        let old = grant_bob(&svc, id).await.control.unwrap().grant_id;
        svc.control(BOB, 20, id, ControlAction::Revoke)
            .await
            .unwrap();
        let new = grant_bob(&svc, id).await.control.unwrap();
        assert_ne!(new.grant_id, old);
        svc.media_notice(MediaNotice::RouteFailed {
            room_id: id,
            grant_id: old,
        })
        .await;
        assert_eq!(svc.store.get(id).unwrap().control, Some(new));
    }

    #[tokio::test]
    async fn share_play_approval_cannot_grant_a_replacement_request() {
        let (svc, _, id) = share_play_call().await;
        svc.control(BOB, 20, id, ControlAction::Request { host_id: ALICE })
            .await
            .unwrap();
        let approved = grant(&svc, id);
        svc.control(BOB, 20, id, ControlAction::Revoke)
            .await
            .unwrap();
        svc.control(BOB, 20, id, ControlAction::Request { host_id: ALICE })
            .await
            .unwrap();
        let err = svc.control(ALICE, 10, id, approved).await.unwrap_err();
        assert_eq!(err.describe().1, "control_not_allowed");
        assert!(!svc.store.get(id).unwrap().control.unwrap().granted);
    }

    #[tokio::test]
    async fn share_play_restarted_share_drops_old_grant() {
        let (svc, _, id) = share_play_call().await;
        grant_bob(&svc, id).await;
        svc.screen_share(ALICE, 10, id, false, true, false)
            .await
            .unwrap();
        let call = svc
            .screen_share(ALICE, 10, id, true, true, false)
            .await
            .unwrap();
        assert_eq!(call.control, None);
    }

    #[tokio::test]
    async fn laser_toggle_keeps_the_share_and_its_grant() {
        let (svc, _, id) = share_play_call().await;
        assert!(svc.store.get(id).unwrap().laser_user_ids().is_empty());
        let before = grant_bob(&svc, id).await;
        let on = svc
            .screen_share(ALICE, 10, id, true, true, true)
            .await
            .unwrap();
        assert_eq!(on.laser_user_ids(), vec![ALICE]);
        assert_eq!(
            on.control, before.control,
            "toggling the laser keeps Share Play"
        );
        let off = svc
            .screen_share(ALICE, 10, id, true, true, false)
            .await
            .unwrap();
        assert!(off.laser_user_ids().is_empty());
        svc.screen_share(ALICE, 10, id, true, true, true)
            .await
            .unwrap();
        let stopped = svc
            .screen_share(ALICE, 10, id, false, false, true)
            .await
            .unwrap();
        assert!(
            stopped.laser_user_ids().is_empty(),
            "no laser without a share"
        );
    }

    #[tokio::test]
    async fn a_block_ends_the_dm_call_and_it_cannot_be_picked_up() {
        let (svc, events, _) = setup();
        let call = svc.start(ALICE, DM).await.unwrap();
        svc.blocks.block(BOB, ALICE).await.unwrap();

        let err = svc.accept(BOB, call.id).await.unwrap_err();
        assert_eq!(err.describe().1, "cannot_message");
        let err = svc
            .join(ALICE, 10, 100, call.id, "offer".into())
            .await
            .unwrap_err();
        assert_eq!(err.describe().1, "cannot_message");

        svc.end_dm_call(BOB, ALICE).await;
        assert!(svc.store.get(call.id).is_none());
        assert!(pushes(&events, ALICE).contains(&"ended"));
        assert!(pushes(&events, BOB).contains(&"ended"));
    }

    #[tokio::test]
    async fn end_dm_call_leaves_other_calls_alone() {
        let (svc, _, _) = setup();
        let call = svc.start(ALICE, DM).await.unwrap();
        svc.end_dm_call(ALICE, EVE).await;
        assert!(svc.store.get(call.id).is_some());
    }

    #[tokio::test]
    async fn h264_follows_who_is_in_the_call_and_the_switch() {
        let main = "a=fmtp:1 packetization-mode=1;profile-level-id=4d001f\r\n";
        let high = format!("{main}a=fmtp:2 packetization-mode=1;profile-level-id=64001f\r\n");
        for on in [true, false] {
            let expect = |h264| if on { h264 } else { H264::None };
            let (svc, _, _) = setup_with(vec![ALICE, BOB, EVE], on);
            let id = svc.start(ALICE, DM).await.unwrap().id;
            let (call, _) = svc.join(ALICE, 1, 10, id, high.clone()).await.unwrap();
            assert_eq!(call.h264(), expect(H264::High));
            let (call, _) = svc.join(BOB, 2, 20, id, main.into()).await.unwrap();
            assert_eq!(call.h264(), expect(H264::Main));
            let (call, _) = svc.join(EVE, 3, 30, id, "offer".into()).await.unwrap();
            assert_eq!(call.h264(), H264::None);
            let call = svc.leave(EVE, 30, id).await.unwrap();
            assert_eq!(call.h264(), expect(H264::Main));
        }
    }

    async fn joined_dm() -> (Arc<CallService>, i64) {
        let (svc, _, _) = setup();
        let id = svc.start(ALICE, DM).await.unwrap().id;
        for (user, conn) in [(ALICE, 10), (BOB, 20)] {
            svc.join(user, conn as i64, conn, id, "offer".into())
                .await
                .unwrap();
        }
        (svc, id)
    }

    async fn ask_p2p(svc: &CallService, id: i64) -> i64 {
        let call = svc.p2p(ALICE, 10, id, P2pAction::Request).await.unwrap();
        let p2p = call.p2p.unwrap();
        assert!(!p2p.accepted);
        p2p.request_id
    }

    async fn p2p_code(svc: &CallService, me: i64, conn: u64, id: i64, a: P2pAction) -> String {
        let err = svc.p2p(me, conn, id, a).await.unwrap_err();
        err.describe().1.to_string()
    }

    #[tokio::test]
    async fn watch_together_survives_switching_to_p2p_and_back() {
        let (svc, id) = joined_dm().await;
        let load = WatchAction::Load {
            video_id: "dQw4w9WgXcQ".into(),
            position_ms: 30_000,
        };
        let video = svc.watch(ALICE, 10, id, load).await.unwrap().watch.unwrap();
        let request_id = ask_p2p(&svc, id).await;
        let direct = svc
            .p2p(BOB, 20, id, P2pAction::Accept { request_id })
            .await
            .unwrap();
        assert_eq!(direct.watch.as_ref(), Some(&video));

        let paused = svc
            .watch(
                BOB,
                20,
                id,
                WatchAction::Pause {
                    position_ms: 42_000,
                },
            )
            .await
            .unwrap();
        assert_eq!(paused.p2p, direct.p2p);
        let relayed = svc
            .p2p(ALICE, 10, id, P2pAction::Stop { request_id })
            .await
            .unwrap();
        assert_eq!(relayed.p2p, None);
        let watch = relayed.watch.unwrap();
        assert_eq!(watch.video_id, video.video_id);
        assert!(!watch.playing);
        assert_eq!(watch.position_ms, 42_000);
    }

    #[tokio::test]
    async fn p2p_needs_the_other_person_to_accept() {
        let (svc, id) = joined_dm().await;
        let request_id = ask_p2p(&svc, id).await;
        let accept = P2pAction::Accept { request_id };
        assert_eq!(
            p2p_code(&svc, ALICE, 10, id, accept).await,
            "p2p_not_allowed"
        );
        assert_eq!(
            p2p_code(&svc, BOB, 21, id, accept).await,
            "p2p_unavailable",
            "a login outside the call cannot answer"
        );
        let again = svc.p2p(ALICE, 10, id, P2pAction::Request).await.unwrap();
        assert!(!again.p2p.unwrap().accepted, "asking twice is not consent");
        let call = svc.p2p(BOB, 20, id, accept).await.unwrap();
        assert!(call.p2p.unwrap().accepted);
    }

    #[tokio::test]
    async fn p2p_asking_each_other_counts_as_agreeing() {
        let (svc, id) = joined_dm().await;
        ask_p2p(&svc, id).await;
        let call = svc.p2p(BOB, 20, id, P2pAction::Request).await.unwrap();
        assert!(call.p2p.unwrap().accepted);
    }

    #[tokio::test]
    async fn p2p_old_answers_do_not_touch_a_newer_request() {
        let (svc, id) = joined_dm().await;
        let request_id = ask_p2p(&svc, id).await;
        let call = svc
            .p2p(BOB, 20, id, P2pAction::Decline { request_id })
            .await
            .unwrap();
        assert_eq!(call.p2p, None);
        let newer = ask_p2p(&svc, id).await;
        assert_ne!(newer, request_id);
        let accept = P2pAction::Accept { request_id };
        assert_eq!(p2p_code(&svc, BOB, 20, id, accept).await, "p2p_not_allowed");
        let call = svc
            .p2p(BOB, 20, id, P2pAction::Stop { request_id })
            .await
            .unwrap();
        assert_eq!(call.p2p.unwrap().request_id, newer);
    }

    #[tokio::test]
    async fn p2p_either_side_can_stop() {
        for (user, conn) in [(ALICE, 10), (BOB, 20)] {
            let (svc, id) = joined_dm().await;
            let request_id = ask_p2p(&svc, id).await;
            svc.p2p(BOB, 20, id, P2pAction::Accept { request_id })
                .await
                .unwrap();
            let call = svc
                .p2p(user, conn, id, P2pAction::Stop { request_id })
                .await
                .unwrap();
            assert_eq!(call.p2p, None);
        }
    }

    #[tokio::test]
    async fn p2p_is_for_two_people_already_in_a_direct_call() {
        let (svc, _, id) = share_play_call().await;
        assert_eq!(
            p2p_code(&svc, ALICE, 10, id, P2pAction::Request).await,
            "p2p_unavailable"
        );
        let (svc, _, _) = setup();
        let id = svc.start(ALICE, DM).await.unwrap().id;
        svc.join(ALICE, 10, 10, id, "offer".into()).await.unwrap();
        assert_eq!(
            p2p_code(&svc, ALICE, 10, id, P2pAction::Request).await,
            "p2p_unavailable"
        );
    }

    #[tokio::test]
    async fn p2p_addresses_are_only_relayed_after_both_agreed() {
        let (svc, events, _) = setup();
        let id = svc.start(ALICE, DM).await.unwrap().id;
        for (user, conn) in [(ALICE, 10), (BOB, 20)] {
            svc.join(user, conn as i64, conn, id, "offer".into())
                .await
                .unwrap();
        }
        let request_id = ask_p2p(&svc, id).await;
        let signal = v1::CallP2pSignal {
            call_id: id as u64,
            request_id: request_id as u64,
            attempt: 1,
            kind: v1::CallSdpKind::Offer as i32,
            sdp: "v=0".into(),
        };
        let code = async |user, conn, signal| {
            let err = svc.p2p_signal(user, conn, signal).await.unwrap_err();
            err.describe().1.to_string()
        };
        assert_eq!(code(ALICE, 10, signal.clone()).await, "p2p_not_allowed");
        svc.p2p(BOB, 20, id, P2pAction::Accept { request_id })
            .await
            .unwrap();
        assert_eq!(code(ALICE, 11, signal.clone()).await, "p2p_unavailable");
        assert!(svc.p2p_signal(EVE, 30, signal.clone()).await.is_err());
        let stale = v1::CallP2pSignal {
            request_id: 1,
            ..signal.clone()
        };
        assert_eq!(code(ALICE, 10, stale).await, "p2p_not_allowed");
        let huge = v1::CallP2pSignal {
            sdp: "x".repeat(MAX_SDP_BYTES + 1),
            ..signal.clone()
        };
        assert_eq!(code(ALICE, 10, huge).await, "bad_request");
        assert!(!pushes(&events, BOB).contains(&"p2p_signal"));

        svc.p2p_signal(ALICE, 10, signal).await.unwrap();
        assert!(pushes(&events, BOB).contains(&"p2p_signal"));
        assert!(!pushes(&events, ALICE).contains(&"p2p_signal"));
    }

    #[tokio::test]
    async fn p2p_consent_ends_when_a_connection_changes() {
        let (svc, id) = joined_dm().await;
        let request_id = ask_p2p(&svc, id).await;
        let mut call = svc
            .p2p(BOB, 20, id, P2pAction::Accept { request_id })
            .await
            .unwrap();
        call.settle();
        assert!(call.p2p.is_some());
        call.participants[1].peer_id += 100;
        call.settle();
        assert_eq!(call.p2p, None);
    }

    const BOT: i64 = 50;

    async fn joined_group_with_bot() -> (Arc<CallService>, Arc<Events>, Arc<FakeMedia>, i64) {
        let (svc, events, media) = setup_with_members(vec![ALICE, BOB, EVE]);
        let id = svc.start(ALICE, DM).await.unwrap().id;
        for user in [ALICE, BOB] {
            svc.join(user, user, user as u64, id, "offer".into())
                .await
                .unwrap();
        }
        svc.add_bot(ALICE, ALICE as u64, id, BOT, "Botty".into())
            .await
            .unwrap();
        svc.join(BOT, BOT, BOT as u64, id, "offer".into())
            .await
            .unwrap();
        (svc, events, media, id)
    }

    fn code<T: std::fmt::Debug>(result: Result<T, ApiError>) -> String {
        result.unwrap_err().describe().1.to_string()
    }

    #[tokio::test]
    async fn an_invited_bot_joins_without_joining_the_conversation() {
        let (svc, events, _, id) = joined_group_with_bot().await;
        let call = svc.store.get(id).unwrap();
        assert_eq!(call.participant_user_ids(), [ALICE, BOB, BOT]);
        assert_eq!(call.member_ids, [ALICE, BOB, EVE]);
        assert_eq!(pushes(&events, BOT)[0], "incoming");
        assert_eq!(pushes(&events, BOT).last().unwrap(), &"updated");
        let uninvited = svc.join(51, 51, 51, id, "offer".into()).await;
        assert_eq!(code(uninvited), "call_not_found");
    }

    #[tokio::test]
    async fn only_someone_in_the_call_can_invite_or_remove_a_bot() {
        let (svc, _, _, id) = joined_group_with_bot().await;
        let add = |me: i64, bot: i64| svc.add_bot(me, me as u64, id, bot, "B".into());
        assert_eq!(code(add(EVE, 51).await), "not_joined");
        let removed = svc.remove_bot(EVE, EVE as u64, id, BOT).await;
        assert_eq!(code(removed), "not_joined");
        add(BOB, 51).await.unwrap();
        add(BOB, 52).await.unwrap();
        assert_eq!(add(BOB, 52).await.unwrap().guests.len(), 3);
        assert_eq!(code(add(BOB, 53).await), "too_many_bots_in_call");
    }

    #[tokio::test]
    async fn a_bot_does_not_answer_or_keep_a_call_alive() {
        let (svc, events, media) = setup_with_members(vec![ALICE, BOB, EVE]);
        let id = svc.start(ALICE, DM).await.unwrap().id;
        svc.join(ALICE, 1, 1, id, "offer".into()).await.unwrap();
        svc.add_bot(ALICE, 1, id, BOT, "Botty".into())
            .await
            .unwrap();
        let (call, _) = svc.join(BOT, 50, 50, id, "offer".into()).await.unwrap();
        assert_eq!(call.state, CallState::Ringing);
        svc.join(BOB, 2, 2, id, "offer".into()).await.unwrap();
        svc.connection_closed(2).await;
        assert!(svc.store.get(id).is_none());
        assert_eq!(pushes(&events, BOT).last().unwrap(), &"ended");
        assert!(media.left.lock().unwrap().contains(&2));
    }

    #[tokio::test]
    async fn a_removed_or_leaving_bot_loses_its_invite() {
        let (svc, events, media, id) = joined_group_with_bot().await;
        svc.remove_bot(BOB, BOB as u64, id, BOT).await.unwrap();
        assert_eq!(*media.left.lock().unwrap(), [3]);
        assert_eq!(pushes(&events, BOT).last().unwrap(), &"ended");
        let back = svc.join(BOT, BOT, BOT as u64, id, "offer".into()).await;
        assert_eq!(code(back), "call_not_found");

        let (svc, _, _, id) = joined_group_with_bot().await;
        let call = svc.leave(BOT, BOT as u64, id).await.unwrap();
        assert!(call.guests.is_empty());
        assert_eq!(call.participant_user_ids(), [ALICE, BOB]);
    }

    #[tokio::test]
    async fn a_bot_can_come_back_after_losing_its_connection() {
        let (svc, events, _, id) = joined_group_with_bot().await;
        svc.connection_closed(BOT as u64).await;
        svc.repeat_invites(BOT).await;
        assert_eq!(pushes(&events, BOT).last().unwrap(), &"incoming");
        assert_eq!(
            svc.store.get(id).unwrap().participant_user_ids(),
            [ALICE, BOB]
        );
        svc.join(BOT, BOT, 51, id, "offer".into()).await.unwrap();
    }

    #[tokio::test]
    async fn a_bot_leaves_with_the_group_member_who_added_it() {
        let (svc, events, media, id) = joined_group_with_bot().await;
        svc.join(EVE, EVE, EVE as u64, id, "offer".into())
            .await
            .unwrap();
        svc.member_left(DM, ALICE).await;
        let call = svc.store.get(id).unwrap();
        assert!(call.guests.is_empty());
        assert_eq!(call.participant_user_ids(), [BOB, EVE]);
        let mut left = media.left.lock().unwrap().clone();
        left.sort_unstable();
        assert_eq!(left, [1, 3]);
        assert_eq!(pushes(&events, BOT).last().unwrap(), &"ended");
    }

    #[tokio::test]
    async fn a_bot_joining_ends_the_direct_link() {
        let (svc, id) = joined_dm().await;
        let request_id = ask_p2p(&svc, id).await;
        svc.p2p(BOB, 20, id, P2pAction::Accept { request_id })
            .await
            .unwrap();
        svc.add_bot(ALICE, 10, id, BOT, "Botty".into())
            .await
            .unwrap();
        let (call, _) = svc.join(BOT, 50, 50, id, "offer".into()).await.unwrap();
        assert_eq!(call.p2p, None);
    }
}
