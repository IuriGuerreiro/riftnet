use serde::Deserialize;

use crate::common::error::ApiError;

// INVARIANT: IDs are strings in JSON because Snowflakes don't fit in a JS number.
#[derive(Debug, Deserialize)]
pub struct ReportBody {
    pub user_id: String,
    pub reason: String,
    #[serde(default)]
    pub note: String,
    pub conversation_id: Option<String>,
    pub message_id: Option<String>,
    #[serde(default)]
    pub block: bool,
}

pub fn parse_id(raw: &str) -> Result<i64, ApiError> {
    raw.parse()
        .map_err(|_| ApiError::bad_request("bad_id", "ids must be numbers"))
}
