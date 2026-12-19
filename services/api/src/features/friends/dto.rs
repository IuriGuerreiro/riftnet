use serde::{Deserialize, Serialize};

use super::models::FriendState;
use super::service::FriendEntry;

#[derive(Debug, Deserialize)]
pub struct SendRequestBody {
    pub username: String,
}

#[derive(Debug, Serialize, Default)]
pub struct FriendsResponse {
    pub friends: Vec<FriendEntry>,
    pub incoming: Vec<FriendEntry>,
    pub outgoing: Vec<FriendEntry>,
}

impl From<Vec<FriendEntry>> for FriendsResponse {
    fn from(entries: Vec<FriendEntry>) -> Self {
        let mut response = Self::default();
        for entry in entries {
            let list = match entry.state {
                FriendState::Friend => &mut response.friends,
                FriendState::Incoming => &mut response.incoming,
                FriendState::Outgoing => &mut response.outgoing,
                FriendState::None => continue,
            };
            list.push(entry);
        }
        response
    }
}
