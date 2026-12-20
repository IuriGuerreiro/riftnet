use super::models::ServerMember;
use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
pub struct NameInput {
    pub name: String,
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
        };
        assert_eq!(
            to_value(membership).unwrap(),
            json!({"id": "9223372036854775807", "name": "test", "is_owner": true})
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
