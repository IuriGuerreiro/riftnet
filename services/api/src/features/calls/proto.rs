use protocol::v1;

use super::models::Call;

pub fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64)
}

fn wire_ids(ids: Vec<i64>) -> Vec<u64> {
    ids.into_iter().map(|id| id as u64).collect()
}

impl From<&Call> for v1::Call {
    fn from(c: &Call) -> Self {
        Self {
            id: c.id as u64,
            revision: c.revision,
            conversation_id: c.conversation_id as u64,
            caller_id: c.caller_id as u64,
            state: c.state as i32,
            participant_ids: wire_ids(c.participant_user_ids()),
            sharing_user_ids: wire_ids(c.sharing_user_ids()),
            controllable_user_ids: wire_ids(c.controllable_user_ids()),
            laser_user_ids: wire_ids(c.laser_user_ids()),
            control: c.control.map(|k| v1::CallControlState {
                host_id: k.host_id as u64,
                controller_id: k.controller_id as u64,
                granted: k.granted,
                grant_id: k.grant_id as u64,
                request_id: k.request_id as u64,
            }),
            watch: c.watch.as_ref().map(|w| v1::WatchState {
                id: w.id as u64,
                video_id: w.video_id.clone(),
                playing: w.playing,
                position_ms: w.position_ms,
                updated_at_ms: w.updated_at_ms,
                server_now_ms: now_ms(),
                started_by: w.started_by as u64,
                actor_id: w.actor_id as u64,
                last_action: w.last_action as i32,
            }),
            p2p: c.p2p.map(|p| v1::CallP2pState {
                requester_id: p.requester_id as u64,
                request_id: p.request_id as u64,
                accepted: p.accepted,
            }),
            h264: c.h264() as i32,
            bots: c
                .guests
                .iter()
                .map(|g| v1::CallBot {
                    user_id: g.user_id as u64,
                    name: g.name.clone(),
                    added_by: g.added_by as u64,
                })
                .collect(),
        }
    }
}
