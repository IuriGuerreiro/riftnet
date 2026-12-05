use chrono::{DateTime, Utc};

use crate::common::error::ApiError;

pub const MAX_NOTE_CHARS: usize = 1000;

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Block {
    pub blocked_id: i64,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ReportReason {
    Spam,
    Harassment,
    Other,
}

impl ReportReason {
    pub fn parse(raw: &str) -> Result<Self, ApiError> {
        match raw {
            "spam" => Ok(Self::Spam),
            "harassment" => Ok(Self::Harassment),
            "other" => Ok(Self::Other),
            _ => Err(ApiError::bad_request(
                "bad_reason",
                "reason must be spam, harassment or other",
            )),
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Spam => "spam",
            Self::Harassment => "harassment",
            Self::Other => "other",
        }
    }
}

#[derive(Debug, Clone)]
pub struct NewReport {
    pub id: i64,
    pub reporter_id: i64,
    pub target_id: i64,
    pub message: Option<(i64, i64)>,
    pub reason: ReportReason,
    pub note: String,
}

// INVARIANT: block errors never say who blocked whom, so the blocked person can't tell.
pub fn blocked_dm() -> ApiError {
    ApiError::bad_request("cannot_message", "your message could not be delivered")
}

pub fn blocked_friend_request() -> ApiError {
    ApiError::bad_request(
        "friend_request_failed",
        "couldn't send a friend request to that user",
    )
}
