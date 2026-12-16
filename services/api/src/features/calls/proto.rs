use protocol::v1;

use super::models::Call;

impl From<&Call> for v1::Call {
    fn from(c: &Call) -> Self {
        Self {
            id: c.id as u64,
            conversation_id: c.conversation_id as u64,
            caller_id: c.caller_id as u64,
            state: c.state as i32,
            participant_ids: c
                .participant_user_ids()
                .into_iter()
                .map(|id| id as u64)
                .collect(),
            sharing_user_ids: c
                .sharing_user_ids()
                .into_iter()
                .map(|id| id as u64)
                .collect(),
            controllable_user_ids: c
                .controllable_user_ids()
                .into_iter()
                .map(|id| id as u64)
                .collect(),
            laser_user_ids: c.laser_user_ids().into_iter().map(|id| id as u64).collect(),
            control: c.control.map(|k| v1::CallControlState {
                host_id: k.host_id as u64,
                controller_id: k.controller_id as u64,
                granted: k.granted,
                grant_id: k.grant_id as u64,
                request_id: k.request_id as u64,
            }),
            p2p: c.p2p.map(|p| v1::CallP2pState {
                requester_id: p.requester_id as u64,
                request_id: p.request_id as u64,
                accepted: p.accepted,
            }),
            h264: c.h264() as i32,
        }
    }
}
