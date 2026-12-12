use crate::common::error::ApiError;

pub const MAX_NOTE_CHARS: usize = 1000;

#[derive(Debug, Clone)]
pub struct NewReport {
    pub id: i64,
    pub reporter_id: i64,
    pub target_id: i64,
    pub message: Option<(i64, i64)>,
    pub reason: String,
    pub note: String,
}

// INVARIANT: block errors never say who blocked whom, so the blocked person can't tell.
pub fn blocked_dm() -> ApiError {
    ApiError::bad_request("cannot_message", "your message could not be delivered")
}
