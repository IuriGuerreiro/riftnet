use super::models::{ChannelAccess, ServerMember};
use super::permissions::Permissions;
use super::role_service::{NewRole, RoleChanges};
use crate::common::error::ApiError;
use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
pub struct NameInput {
    pub name: String,
}

#[derive(Deserialize)]
pub struct ChannelInput {
    pub name: String,
    access: Option<AccessInput>,
}

#[derive(Deserialize)]
struct AccessInput {
    view_role_ids: Vec<String>,
    post_role_ids: Vec<String>,
}

impl ChannelInput {
    pub fn access(&self) -> Result<Option<ChannelAccess>, ApiError> {
        let Some(access) = &self.access else {
            return Ok(None);
        };
        Ok(Some(ChannelAccess {
            view_role_ids: role_ids(&access.view_role_ids)?,
            post_role_ids: role_ids(&access.post_role_ids)?,
        }))
    }
}

#[derive(Deserialize)]
pub struct NewRoleInput {
    name: String,
    #[serde(default)]
    color: i32,
    #[serde(default)]
    permissions: Permissions,
}

impl From<NewRoleInput> for NewRole {
    fn from(input: NewRoleInput) -> Self {
        Self {
            name: input.name,
            color: input.color,
            permissions: input.permissions,
        }
    }
}

#[derive(Deserialize)]
pub struct RoleChangesInput {
    name: Option<String>,
    color: Option<i32>,
    permissions: Option<Permissions>,
}

impl From<RoleChangesInput> for RoleChanges {
    fn from(input: RoleChangesInput) -> Self {
        Self {
            name: input.name,
            color: input.color,
            permissions: input.permissions,
        }
    }
}

#[derive(Deserialize)]
pub struct RoleOrderInput {
    role_ids: Vec<String>,
}

impl RoleOrderInput {
    pub fn ids(&self) -> Result<Vec<i64>, ApiError> {
        role_ids(&self.role_ids)
    }
}

fn role_ids(raw: &[String]) -> Result<Vec<i64>, ApiError> {
    raw.iter()
        .map(|id| {
            id.parse()
                .map_err(|_| ApiError::bad_request("bad_id", "ids must be numbers"))
        })
        .collect()
}

#[derive(Deserialize, Serialize)]
pub struct ServerInvite {
    pub token: String,
}

#[derive(Deserialize)]
pub struct MembersQuery {
    #[serde(default)]
    pub after_id: i64,
}

#[derive(Serialize)]
pub struct MembersPage {
    pub members: Vec<ServerMember>,
    pub next_after_id: Option<String>,
}

impl From<Vec<ServerMember>> for MembersPage {
    fn from(mut members: Vec<ServerMember>) -> Self {
        let next_after_id = if members.len() > 100 {
            members.truncate(100);
            members.last().map(|row| row.id.to_string())
        } else {
            None
        };
        Self {
            members,
            next_after_id,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::super::models::{Server, ServerMembership};
    use super::*;
    use serde_json::{json, to_value};

    #[test]
    fn membership_has_flat_fields_and_lossless_ids() {
        let membership = ServerMembership {
            server: Server {
                id: i64::MAX,
                name: "test".into(),
            },
            is_owner: true,
            permissions: Permissions::ALL,
            rank: 7,
        };
        assert_eq!(
            to_value(membership).unwrap(),
            json!({
                "id": "9223372036854775807", "name": "test", "is_owner": true, "rank": 7,
                "permissions": ["manage_server", "manage_roles", "manage_channels", "invite", "kick", "ban"]
            })
        );
    }

    #[test]
    fn member_cursor_only_appears_when_another_page_exists() {
        for size in [0, 100, 101] {
            let members = (1..=size)
                .map(|id| ServerMember {
                    id,
                    name: "member".into(),
                    is_owner: false,
                    role_ids: vec![],
                })
                .collect::<Vec<_>>();
            let page = to_value(MembersPage::from(members)).unwrap();
            assert_eq!(
                page["members"].as_array().unwrap().len(),
                size.min(100) as usize
            );
            if size > 100 {
                assert_eq!(page["next_after_id"], "100");
                assert_eq!(page["members"][99]["id"], "100");
            } else {
                assert!(page["next_after_id"].is_null());
            }
        }
    }
}
