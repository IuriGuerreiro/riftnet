use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

use super::service::BlockEntry;
use crate::common::error::ApiError;
use crate::features::users::dto::UserDto;

#[derive(Debug, Serialize)]
pub struct BlockDto {
    pub user: UserDto,
    pub since: DateTime<Utc>,
}

impl From<BlockEntry> for BlockDto {
    fn from(entry: BlockEntry) -> Self {
        Self {
            user: entry.user.into(),
            since: entry.since,
        }
    }
}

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
