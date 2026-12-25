use std::time::Duration;

use super::h264::H264;

pub const RING_TIMEOUT: Duration = Duration::from_secs(30);
pub const JOIN_TIMEOUT: Duration = Duration::from_secs(30);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CallState {
    Ringing = 1,
    Active = 2,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EndReason {
    Hangup = 1,
    Declined = 2,
    Missed = 3,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Participant {
    pub user_id: i64,
    pub device_id: i64,
    pub connection_id: u64,
    pub peer_id: u64,
    pub sharing_screen: bool,
    pub controllable: bool,
    pub laser: bool,
    pub share_id: i64,
    pub h264: H264,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Control {
    pub host_id: i64,
    pub controller_id: i64,
    pub granted: bool,
    pub grant_id: i64,
    pub request_id: i64,
    pub host_connection_id: u64,
    pub host_peer_id: u64,
    pub host_share_id: i64,
    pub controller_connection_id: u64,
    pub controller_peer_id: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ControlAction {
    Request { host_id: i64 },
    Grant { viewer_id: i64, request_id: i64 },
    Deny { viewer_id: i64, request_id: i64 },
    Revoke,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ControlError {
    NotAvailable,
    Busy,
    NotAllowed,
}

pub const MAX_WATCH_POSITION_MS: u64 = 48 * 60 * 60 * 1000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WatchKind {
    Load = 1,
    Play = 2,
    Pause = 3,
    Seek = 4,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Watch {
    pub id: i64,
    pub video_id: String,
    pub playing: bool,
    pub position_ms: u64,
    pub updated_at_ms: u64,
    pub started_by: i64,
    pub actor_id: i64,
    pub last_action: WatchKind,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum WatchAction {
    Load { video_id: String, position_ms: u64 },
    Play { position_ms: u64 },
    Pause { position_ms: u64 },
    Seek { position_ms: u64 },
    Stop,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WatchError {
    NotJoined,
    NothingPlaying,
    BadVideo,
    LiveSeek,
    ScreenShared,
}

pub fn valid_video_id(id: &str) -> bool {
    if let Some(channel) = id
        .strip_prefix("twitch:")
        .or_else(|| id.strip_prefix("kick:"))
    {
        let kick = id.starts_with("kick:");
        return (1..=if kick { 32 } else { 25 }).contains(&channel.len())
            && channel.bytes().all(|b| {
                b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_' || (kick && b == b'-')
            });
    }
    if let Some(vod) = id.strip_prefix("twitch-vod:") {
        return (1..=20).contains(&vod.len()) && vod.bytes().all(|b| b.is_ascii_digit());
    }
    id.len() == 11
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct P2p {
    pub requester_id: i64,
    pub request_id: i64,
    pub accepted: bool,
    pub peer_ids: [u64; 2],
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum P2pAction {
    Request,
    Accept { request_id: i64 },
    Decline { request_id: i64 },
    Stop { request_id: i64 },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum P2pError {
    NotAvailable,
    NotAllowed,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Guest {
    pub user_id: i64,
    pub name: String,
    pub added_by: i64,
}

pub const MAX_GUESTS: usize = 3;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GuestError {
    NotJoined,
    TooMany,
}

#[derive(Debug, Clone)]
pub struct Call {
    pub revision: u64,
    pub id: i64,
    pub conversation_id: i64,
    pub caller_id: i64,
    pub state: CallState,
    pub member_ids: Vec<i64>,
    pub guests: Vec<Guest>,
    pub participants: Vec<Participant>,
    pub control: Option<Control>,
    pub watch: Option<Watch>,
    pub p2p: Option<P2p>,
}

impl Call {
    fn user_ids(&self, include: impl Fn(&Participant) -> bool) -> Vec<i64> {
        let mut ids: Vec<_> = self
            .participants
            .iter()
            .filter(|p| include(p))
            .map(|p| p.user_id)
            .collect();
        ids.sort_unstable();
        ids.dedup();
        ids
    }

    pub fn participant_user_ids(&self) -> Vec<i64> {
        self.user_ids(|_| true)
    }

    pub fn is_guest(&self, user_id: i64) -> bool {
        self.guests.iter().any(|g| g.user_id == user_id)
    }

    pub fn can_enter(&self, user_id: i64) -> bool {
        self.member_ids.contains(&user_id) || self.is_guest(user_id)
    }

    pub fn audience(&self) -> Vec<i64> {
        let guests = self.guests.iter().map(|g| g.user_id);
        self.member_ids.iter().copied().chain(guests).collect()
    }

    pub fn people_in_call(&self) -> usize {
        self.user_ids(|p| !self.is_guest(p.user_id)).len()
    }

    pub fn add_guest(&mut self, connection_id: u64, guest: Guest) -> Result<(), GuestError> {
        self.joined(guest.added_by, connection_id)
            .ok_or(GuestError::NotJoined)?;
        if self.is_guest(guest.user_id) {
            return Ok(());
        }
        if self.guests.len() >= MAX_GUESTS {
            return Err(GuestError::TooMany);
        }
        self.guests.push(guest);
        Ok(())
    }

    pub fn take_guests(&mut self, gone: impl Fn(&Guest) -> bool) -> (Vec<i64>, Vec<Participant>) {
        let ids: Vec<i64> = self
            .guests
            .extract_if(.., |g| gone(g))
            .map(|g| g.user_id)
            .collect();
        let peers = self
            .participants
            .extract_if(.., |p| ids.contains(&p.user_id))
            .collect();
        (ids, peers)
    }

    pub fn sharing_user_ids(&self) -> Vec<i64> {
        self.user_ids(|p| p.sharing_screen)
    }

    pub fn controllable_user_ids(&self) -> Vec<i64> {
        self.user_ids(|p| p.sharing_screen && p.controllable)
    }

    pub fn laser_user_ids(&self) -> Vec<i64> {
        self.user_ids(|p| p.sharing_screen && p.laser)
    }

    pub fn h264(&self) -> H264 {
        let people = |p: &&Participant| !self.is_guest(p.user_id);
        let plays = self.participants.iter().filter(people).map(|p| p.h264);
        plays.min().unwrap_or_default()
    }

    fn joined(&self, user_id: i64, connection_id: u64) -> Option<&Participant> {
        self.participants
            .iter()
            .find(|p| p.user_id == user_id && p.connection_id == connection_id)
    }

    fn controllable_share(&self, user_id: i64) -> Option<&Participant> {
        self.participants
            .iter()
            .find(|p| p.user_id == user_id && p.sharing_screen && p.controllable)
    }

    pub fn control_route(&self) -> Option<(u64, u64, u64)> {
        self.control
            .filter(|c| c.granted)
            .map(|c| (c.controller_peer_id, c.host_peer_id, c.grant_id as u64))
    }

    pub fn apply_control(
        &mut self,
        me: i64,
        connection_id: u64,
        action: ControlAction,
        new_id: i64,
    ) -> Result<(), ControlError> {
        match action {
            ControlAction::Request { host_id } => {
                if host_id == me {
                    return Err(ControlError::NotAvailable);
                }
                let viewer = self
                    .joined(me, connection_id)
                    .ok_or(ControlError::NotAvailable)?;
                let host = self
                    .controllable_share(host_id)
                    .ok_or(ControlError::NotAvailable)?;
                let wanted = Control {
                    host_id,
                    controller_id: me,
                    granted: false,
                    grant_id: 0,
                    request_id: new_id,
                    host_connection_id: host.connection_id,
                    host_peer_id: host.peer_id,
                    host_share_id: host.share_id,
                    controller_connection_id: viewer.connection_id,
                    controller_peer_id: viewer.peer_id,
                };
                match self.control {
                    Some(c)
                        if c.host_id == host_id
                            && c.controller_id == me
                            && c.controller_connection_id == connection_id =>
                    {
                        Ok(())
                    }
                    Some(_) => Err(ControlError::Busy),
                    None => {
                        self.control = Some(wanted);
                        Ok(())
                    }
                }
            }
            ControlAction::Grant {
                viewer_id,
                request_id,
            }
            | ControlAction::Deny {
                viewer_id,
                request_id,
            } => {
                let Some(c) = self.control.as_mut() else {
                    return Err(ControlError::NotAllowed);
                };
                if c.host_id != me
                    || c.host_connection_id != connection_id
                    || c.controller_id != viewer_id
                    || c.request_id != request_id
                    || c.granted
                {
                    return Err(ControlError::NotAllowed);
                }
                if matches!(action, ControlAction::Deny { .. }) {
                    self.control = None;
                } else {
                    c.granted = true;
                    c.grant_id = new_id;
                }
                Ok(())
            }
            ControlAction::Revoke => match self.control {
                Some(c) if c.host_id == me || c.controller_id == me => {
                    self.control = None;
                    Ok(())
                }
                _ => Err(ControlError::NotAllowed),
            },
        }
    }

    pub fn apply_watch(
        &mut self,
        me: i64,
        connection_id: u64,
        action: WatchAction,
        id: i64,
        now_ms: u64,
    ) -> Result<(), WatchError> {
        if self.joined(me, connection_id).is_none() {
            return Err(WatchError::NotJoined);
        }
        let (kind, position_ms) = match action {
            WatchAction::Stop => {
                return match self.watch.take() {
                    Some(_) => Ok(()),
                    None => Err(WatchError::NothingPlaying),
                };
            }
            WatchAction::Load {
                video_id,
                position_ms,
            } => {
                if !valid_video_id(&video_id) {
                    return Err(WatchError::BadVideo);
                }
                let live = video_id.starts_with("twitch:") || video_id.starts_with("kick:");
                if self.participants.iter().any(|p| p.sharing_screen) {
                    return Err(WatchError::ScreenShared);
                }
                self.watch = Some(Watch {
                    id,
                    video_id,
                    playing: true,
                    position_ms: if live {
                        0
                    } else {
                        position_ms.min(MAX_WATCH_POSITION_MS)
                    },
                    updated_at_ms: now_ms,
                    started_by: me,
                    actor_id: me,
                    last_action: WatchKind::Load,
                });
                return Ok(());
            }
            WatchAction::Play { position_ms } => (WatchKind::Play, position_ms),
            WatchAction::Pause { position_ms } => (WatchKind::Pause, position_ms),
            WatchAction::Seek { position_ms } => (WatchKind::Seek, position_ms),
        };
        let w = self.watch.as_mut().ok_or(WatchError::NothingPlaying)?;
        let live = w.video_id.starts_with("twitch:") || w.video_id.starts_with("kick:");
        if live && kind == WatchKind::Seek {
            return Err(WatchError::LiveSeek);
        }
        match kind {
            WatchKind::Play => w.playing = true,
            WatchKind::Pause => w.playing = false,
            _ => {}
        }
        w.id = id;
        w.position_ms = if live {
            0
        } else {
            position_ms.min(MAX_WATCH_POSITION_MS)
        };
        w.updated_at_ms = now_ms;
        w.actor_id = me;
        w.last_action = kind;
        Ok(())
    }

    pub fn apply_p2p(
        &mut self,
        me: i64,
        connection_id: u64,
        action: P2pAction,
        new_id: i64,
    ) -> Result<(), P2pError> {
        self.joined(me, connection_id)
            .ok_or(P2pError::NotAvailable)?;
        match action {
            P2pAction::Request => {
                let [a, b] = self.participants.as_slice() else {
                    return Err(P2pError::NotAvailable);
                };
                if self.member_ids.len() != 2 || self.state != CallState::Active {
                    return Err(P2pError::NotAvailable);
                }
                let peer_ids = [a.peer_id, b.peer_id];
                match self.p2p.as_mut() {
                    Some(p) => p.accepted |= p.requester_id != me,
                    None => {
                        self.p2p = Some(P2p {
                            requester_id: me,
                            request_id: new_id,
                            accepted: false,
                            peer_ids,
                        });
                    }
                }
                Ok(())
            }
            P2pAction::Accept { request_id } => match self.p2p.as_mut() {
                Some(p) if p.request_id == request_id && p.requester_id != me => {
                    p.accepted = true;
                    Ok(())
                }
                _ => Err(P2pError::NotAllowed),
            },
            P2pAction::Decline { request_id } => match self.p2p {
                Some(p) if p.request_id == request_id && p.requester_id != me && !p.accepted => {
                    self.p2p = None;
                    Ok(())
                }
                _ => Err(P2pError::NotAllowed),
            },
            P2pAction::Stop { request_id } => {
                self.p2p = self.p2p.filter(|p| p.request_id != request_id);
                Ok(())
            }
        }
    }

    pub fn p2p_partner(
        &self,
        me: i64,
        connection_id: u64,
        request_id: i64,
    ) -> Result<i64, P2pError> {
        self.joined(me, connection_id)
            .ok_or(P2pError::NotAvailable)?;
        self.p2p
            .filter(|p| p.accepted && p.request_id == request_id)
            .ok_or(P2pError::NotAllowed)?;
        self.participants
            .iter()
            .map(|p| p.user_id)
            .find(|id| *id != me)
            .ok_or(P2pError::NotAvailable)
    }

    pub fn settle(&mut self) {
        self.settle_control();
        let peers: Vec<u64> = self.participants.iter().map(|p| p.peer_id).collect();
        self.p2p = self
            .p2p
            .filter(|p| peers.len() == 2 && p.peer_ids.iter().all(|id| peers.contains(id)));
    }

    pub fn settle_control(&mut self) -> bool {
        let Some(c) = self.control else {
            return false;
        };
        let host_ok = self.participants.iter().any(|p| {
            p.user_id == c.host_id
                && p.connection_id == c.host_connection_id
                && p.peer_id == c.host_peer_id
                && p.sharing_screen
                && p.controllable
                && p.share_id == c.host_share_id
        });
        let viewer_ok = self.participants.iter().any(|p| {
            p.user_id == c.controller_id
                && p.connection_id == c.controller_connection_id
                && p.peer_id == c.controller_peer_id
        });
        if host_ok && viewer_ok {
            return false;
        }
        self.control = None;
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const HOST: i64 = 1;
    const VIEWER: i64 = 2;
    const OTHER: i64 = 3;
    const HOST_CONN: u64 = 10;
    const VIEWER_CONN: u64 = 20;
    const REQ: i64 = 444;

    fn participant(user_id: i64, sharing: bool) -> Participant {
        Participant {
            user_id,
            device_id: user_id,
            connection_id: user_id as u64 * 10,
            peer_id: user_id as u64 * 100,
            sharing_screen: sharing,
            controllable: sharing,
            laser: sharing,
            share_id: if sharing { 7 } else { 0 },
            h264: H264::High,
        }
    }

    fn call() -> Call {
        Call {
            revision: 1,
            id: 9,
            conversation_id: 9,
            caller_id: HOST,
            state: CallState::Active,
            member_ids: vec![HOST, VIEWER, OTHER],
            guests: Vec::new(),
            participants: vec![participant(HOST, true), participant(VIEWER, false)],
            control: None,
            watch: None,
            p2p: None,
        }
    }

    #[test]
    fn a_bot_does_not_lower_the_video_codec() {
        let mut c = call();
        c.guests.push(Guest {
            user_id: 50,
            name: "Botty".into(),
            added_by: HOST,
        });
        let mut bot = participant(50, false);
        bot.h264 = H264::None;
        c.participants.push(bot);
        assert_eq!(c.h264(), H264::High);
    }

    const VIDEO: &str = "dQw4w9WgXcQ";

    fn watch_call() -> Call {
        let mut c = call();
        c.participants[0].sharing_screen = false;
        c
    }

    fn load(c: &mut Call, by: i64) -> Result<(), WatchError> {
        c.apply_watch(
            by,
            by as u64 * 10,
            WatchAction::Load {
                video_id: VIDEO.into(),
                position_ms: 0,
            },
            1,
            1_000,
        )
    }

    #[test]
    fn video_ids_are_validated() {
        assert!(valid_video_id(VIDEO));
        assert!(valid_video_id("a-b_c123456"));
        for bad in ["", "short", "dQw4w9WgXcQx", "dQw4w9WgX/Q", "https://you"] {
            assert!(!valid_video_id(bad), "{bad}");
        }
        let mut c = watch_call();
        assert_eq!(
            c.apply_watch(
                HOST,
                HOST_CONN,
                WatchAction::Load {
                    video_id: "javascript:".into(),
                    position_ms: 0
                },
                1,
                0
            ),
            Err(WatchError::BadVideo)
        );
        assert_eq!(c.watch, None);
    }

    #[test]
    fn streams_allow_shared_pause_but_only_recordings_allow_seek() {
        for bad in [
            "kick:",
            "kick:../foo",
            "twitch:abc?x",
            "twitch-vod:abc",
            "twitch:foo-bar",
            "twitch:abcdefghijklmnopqrstuvwxyz",
        ] {
            assert!(!valid_video_id(bad));
        }
        for source in ["kick:a-b", "twitch:abc_123", "twitch-vod:123"] {
            let mut c = watch_call();
            let mut apply = |action| {
                c.apply_watch(HOST, HOST_CONN, action, 1, 1000)?;
                Ok(c.watch.clone().unwrap())
            };
            let live = source != "twitch-vod:123";
            let w = apply(WatchAction::Load {
                video_id: source.into(),
                position_ms: 5000,
            })
            .unwrap();
            assert_eq!(w.position_ms, if live { 0 } else { 5000 });
            let paused = apply(WatchAction::Pause { position_ms: 6000 }).unwrap();
            assert!(!paused.playing);
            assert_eq!(paused.position_ms, if live { 0 } else { 6000 });
            let seek = apply(WatchAction::Seek { position_ms: 3000 });
            if live {
                assert_eq!(seek, Err(WatchError::LiveSeek));
            } else {
                assert_eq!(seek.unwrap().position_ms, 3000);
            }
            assert!(apply(WatchAction::Play { position_ms: 0 }).unwrap().playing);
        }
    }

    #[test]
    fn any_participant_controls_playback() {
        let mut c = watch_call();
        load(&mut c, HOST).unwrap();
        let w = c.watch.clone().unwrap();
        assert!(w.playing);
        assert_eq!((w.started_by, w.actor_id), (HOST, HOST));

        c.apply_watch(
            VIEWER,
            VIEWER_CONN,
            WatchAction::Pause { position_ms: 5_000 },
            2,
            6_000,
        )
        .unwrap();
        let w = c.watch.clone().unwrap();
        assert!(!w.playing);
        assert_eq!((w.id, w.position_ms, w.updated_at_ms), (2, 5_000, 6_000));
        assert_eq!((w.started_by, w.actor_id), (HOST, VIEWER));
        assert_eq!(w.last_action, WatchKind::Pause);

        c.apply_watch(
            HOST,
            HOST_CONN,
            WatchAction::Seek {
                position_ms: 60_000,
            },
            3,
            7_000,
        )
        .unwrap();
        let w = c.watch.clone().unwrap();
        assert!(!w.playing, "seek keeps the paused state");
        assert_eq!(w.position_ms, 60_000);

        c.apply_watch(
            VIEWER,
            VIEWER_CONN,
            WatchAction::Play {
                position_ms: 60_000,
            },
            4,
            8_000,
        )
        .unwrap();
        assert!(c.watch.as_ref().unwrap().playing);

        c.apply_watch(VIEWER, VIEWER_CONN, WatchAction::Stop, 5, 9_000)
            .unwrap();
        assert_eq!(c.watch, None);
    }

    #[test]
    fn switching_replaces_the_only_video_for_the_call() {
        let mut c = watch_call();
        load(&mut c, HOST).unwrap();
        c.apply_watch(
            VIEWER,
            VIEWER_CONN,
            WatchAction::Load {
                video_id: "twitch:example".into(),
                position_ms: 0,
            },
            2,
            2000,
        )
        .unwrap();
        assert_eq!(c.watch.as_ref().unwrap().video_id, "twitch:example");
        c.apply_watch(HOST, HOST_CONN, WatchAction::Stop, 3, 3000)
            .unwrap();
        assert!(c.watch.is_none());
    }

    #[test]
    fn watch_needs_a_joined_connection() {
        let mut c = watch_call();
        assert_eq!(
            c.apply_watch(
                OTHER,
                30,
                WatchAction::Load {
                    video_id: VIDEO.into(),
                    position_ms: 0
                },
                1,
                0
            ),
            Err(WatchError::NotJoined)
        );
        assert_eq!(
            c.apply_watch(
                VIEWER,
                VIEWER_CONN + 1,
                WatchAction::Play { position_ms: 0 },
                1,
                0
            ),
            Err(WatchError::NotJoined),
            "second login of a participant"
        );
    }

    #[test]
    fn play_pause_seek_stop_need_a_video() {
        let mut c = watch_call();
        for action in [
            WatchAction::Play { position_ms: 0 },
            WatchAction::Pause { position_ms: 0 },
            WatchAction::Seek { position_ms: 0 },
            WatchAction::Stop,
        ] {
            assert_eq!(
                c.apply_watch(HOST, HOST_CONN, action, 1, 0),
                Err(WatchError::NothingPlaying)
            );
        }
    }

    #[test]
    fn cannot_watch_while_someone_shares() {
        let mut c = call();
        assert_eq!(load(&mut c, VIEWER), Err(WatchError::ScreenShared));
        assert_eq!(c.watch, None);
    }

    #[test]
    fn positions_are_clamped() {
        let mut c = watch_call();
        load(&mut c, HOST).unwrap();
        c.apply_watch(
            HOST,
            HOST_CONN,
            WatchAction::Seek {
                position_ms: u64::MAX,
            },
            2,
            0,
        )
        .unwrap();
        assert_eq!(c.watch.unwrap().position_ms, MAX_WATCH_POSITION_MS);
    }

    fn request(c: &mut Call) -> Result<(), ControlError> {
        c.apply_control(
            VIEWER,
            VIEWER_CONN,
            ControlAction::Request { host_id: HOST },
            REQ,
        )
    }

    fn grant(c: &mut Call, conn: u64, id: i64) -> Result<(), ControlError> {
        c.apply_control(
            HOST,
            conn,
            ControlAction::Grant {
                viewer_id: VIEWER,
                request_id: REQ,
            },
            id,
        )
    }

    #[test]
    fn h264_is_what_everyone_plays() {
        let mut c = call();
        assert_eq!(c.h264(), H264::High);
        c.participants[1].h264 = H264::Main;
        assert_eq!(c.h264(), H264::Main);
        c.participants.push(participant(OTHER, false));
        c.participants[2].h264 = H264::None;
        assert_eq!(c.h264(), H264::None);
        c.participants.clear();
        assert_eq!(c.h264(), H264::None);
    }

    #[test]
    fn grant_must_name_the_current_request() {
        let mut c = call();
        request(&mut c).unwrap();
        assert_eq!(c.control.unwrap().request_id, REQ);
        c.apply_control(VIEWER, VIEWER_CONN, ControlAction::Revoke, 0)
            .unwrap();
        c.apply_control(
            VIEWER,
            VIEWER_CONN,
            ControlAction::Request { host_id: HOST },
            REQ + 1,
        )
        .unwrap();
        assert_eq!(grant(&mut c, HOST_CONN, 555), Err(ControlError::NotAllowed));
        assert!(!c.control.unwrap().granted);
        c.apply_control(
            HOST,
            HOST_CONN,
            ControlAction::Grant {
                viewer_id: VIEWER,
                request_id: REQ + 1,
            },
            556,
        )
        .unwrap();
        assert_eq!(c.control.unwrap().grant_id, 556);
    }

    fn granted(c: &mut Call) {
        request(c).unwrap();
        grant(c, HOST_CONN, 555).unwrap();
    }

    #[test]
    fn request_binds_connections_peers_and_share() {
        let mut c = call();
        request(&mut c).unwrap();
        let k = c.control.unwrap();
        assert!(!k.granted);
        assert_eq!(k.grant_id, 0);
        assert_eq!(
            (k.host_connection_id, k.host_peer_id, k.host_share_id),
            (10, 100, 7)
        );
        assert_eq!(
            (k.controller_connection_id, k.controller_peer_id),
            (20, 200)
        );
        assert_eq!(c.control_route(), None, "nothing relayed while pending");
        grant(&mut c, HOST_CONN, 555).unwrap();
        let k = c.control.unwrap();
        assert!(k.granted);
        assert_eq!(k.grant_id, 555);
        assert_eq!(c.control_route(), Some((200, 100, 555)));
    }

    #[test]
    fn requesting_twice_is_a_noop() {
        let mut c = call();
        granted(&mut c);
        request(&mut c).unwrap();
        assert_eq!(c.control.unwrap().grant_id, 555);
    }

    #[test]
    fn granting_again_is_refused() {
        let mut c = call();
        granted(&mut c);
        assert_eq!(grant(&mut c, HOST_CONN, 556), Err(ControlError::NotAllowed));
        assert_eq!(c.control.unwrap().grant_id, 555);
    }

    #[test]
    fn only_one_controller() {
        let mut c = call();
        c.participants.push(participant(OTHER, false));
        granted(&mut c);
        assert_eq!(
            c.apply_control(OTHER, 30, ControlAction::Request { host_id: HOST }, 0),
            Err(ControlError::Busy)
        );
    }

    #[test]
    fn request_needs_the_joined_connection() {
        let mut c = call();
        assert_eq!(
            c.apply_control(VIEWER, 21, ControlAction::Request { host_id: HOST }, 0),
            Err(ControlError::NotAvailable),
            "second login of the viewer, not in the call"
        );
    }

    #[test]
    fn cannot_request_from_non_sharer_or_self_or_uncontrollable() {
        let mut c = call();
        assert_eq!(
            c.apply_control(
                HOST,
                HOST_CONN,
                ControlAction::Request { host_id: VIEWER },
                0
            ),
            Err(ControlError::NotAvailable)
        );
        assert_eq!(
            c.apply_control(HOST, HOST_CONN, ControlAction::Request { host_id: HOST }, 0),
            Err(ControlError::NotAvailable)
        );
        assert_eq!(
            c.apply_control(OTHER, 30, ControlAction::Request { host_id: HOST }, 0),
            Err(ControlError::NotAvailable),
            "not in the call"
        );
        c.participants[0].controllable = false;
        assert_eq!(request(&mut c), Err(ControlError::NotAvailable));
    }

    #[test]
    fn only_the_hosts_sharing_connection_grants() {
        let mut c = call();
        request(&mut c).unwrap();
        assert_eq!(
            c.apply_control(
                VIEWER,
                VIEWER_CONN,
                ControlAction::Grant {
                    viewer_id: VIEWER,
                    request_id: REQ,
                },
                1
            ),
            Err(ControlError::NotAllowed)
        );
        assert_eq!(
            grant(&mut c, HOST_CONN + 1, 1),
            Err(ControlError::NotAllowed),
            "host's second login (not the sharing connection)"
        );
        assert_eq!(
            c.apply_control(
                HOST,
                HOST_CONN,
                ControlAction::Grant {
                    viewer_id: OTHER,
                    request_id: REQ,
                },
                1
            ),
            Err(ControlError::NotAllowed)
        );
        assert!(!c.control.unwrap().granted);
        assert_eq!(
            c.apply_control(
                HOST,
                HOST_CONN + 1,
                ControlAction::Deny {
                    viewer_id: VIEWER,
                    request_id: REQ,
                },
                0
            ),
            Err(ControlError::NotAllowed)
        );
    }

    #[test]
    fn deny_clears_the_request() {
        let mut c = call();
        request(&mut c).unwrap();
        c.apply_control(
            HOST,
            HOST_CONN,
            ControlAction::Deny {
                viewer_id: VIEWER,
                request_id: REQ,
            },
            0,
        )
        .unwrap();
        assert_eq!(c.control, None);
    }

    #[test]
    fn either_side_can_revoke_from_any_connection_but_not_outsiders() {
        for (by, conn) in [(HOST, HOST_CONN + 1), (VIEWER, VIEWER_CONN + 1)] {
            let mut c = call();
            granted(&mut c);
            c.apply_control(by, conn, ControlAction::Revoke, 0).unwrap();
            assert_eq!(c.control, None);
        }
        let mut c = call();
        granted(&mut c);
        assert_eq!(
            c.apply_control(OTHER, 30, ControlAction::Revoke, 0),
            Err(ControlError::NotAllowed)
        );
    }

    #[test]
    fn control_ends_when_the_stream_stops() {
        let mut c = call();
        granted(&mut c);
        c.participants[0].sharing_screen = false;
        assert!(c.settle_control());
        assert_eq!(c.control, None);
    }

    #[test]
    fn control_ends_when_the_host_restarts_the_share() {
        let mut c = call();
        granted(&mut c);
        c.participants[0].share_id = 8;
        assert!(c.settle_control());
    }

    #[test]
    fn control_ends_when_either_side_leaves() {
        for gone in [HOST, VIEWER] {
            let mut c = call();
            granted(&mut c);
            c.participants.retain(|p| p.user_id != gone);
            assert!(c.settle_control());
        }
    }

    #[test]
    fn control_ends_when_a_bound_peer_changes() {
        let mut c = call();
        granted(&mut c);
        c.participants[1].peer_id = 201;
        assert!(c.settle_control());
    }

    #[test]
    fn settle_keeps_valid_control() {
        let mut c = call();
        granted(&mut c);
        assert!(!c.settle_control());
        assert!(c.control.is_some());
    }
}
