use anyhow::{Context, ensure};
use common::snowflake::Snowflake;
use protocol::v1::SendChannelMessage;

use super::AppState;
use crate::features::auth::passwords::{Passwords, Verdict};
use crate::features::auth::repository::AuthRepo;
use crate::features::servers::models::ChannelAccess;
use crate::features::servers::permissions::Permission::{self, Ban, Kick};
use crate::features::servers::role_service::NewRole;

const MAYA: usize = 0;
const LEO: usize = 1;
const NORA: usize = 2;

struct SeedServer {
    name: &'static str,
    owner: usize,
    roles: &'static [(&'static str, i32, &'static [Permission])],
    members: &'static [(usize, Option<&'static str>)],
    channels: &'static [SeedChannel],
}

struct SeedChannel {
    name: &'static str,
    view: &'static [&'static str],
    post: &'static [&'static str],
    lines: &'static [(usize, &'static str)],
}

const SERVERS: [SeedServer; 2] = [
    SeedServer {
        name: "Game Night",
        owner: MAYA,
        roles: &[("Raider", 0x00f5_9e0b, &[])],
        members: &[(LEO, Some("Admin")), (NORA, Some("Raider"))],
        channels: &[
            SeedChannel {
                name: "general",
                view: &["Everyone"],
                post: &["Everyone"],
                lines: &[
                    (MAYA, "Welcome to **Game Night**! Say hi 👋"),
                    (NORA, "Hi! When do we start?"),
                    (LEO, "Friday at 8 pm, as always."),
                ],
            },
            SeedChannel {
                name: "announcements",
                view: &["Everyone"],
                post: &[],
                lines: &[
                    (MAYA, "Friday's game is the lighthouse map."),
                    (LEO, "Update your game before Friday, the patch is big."),
                ],
            },
            SeedChannel {
                name: "staff",
                view: &[],
                post: &[],
                lines: &[
                    (MAYA, "Should we open a second lobby this week?"),
                    (LEO, "Let's see how many people show up first."),
                ],
            },
            SeedChannel {
                name: "raids",
                view: &["Raider"],
                post: &["Raider"],
                lines: &[(NORA, "I can tank tonight."), (LEO, "Great, I'll heal.")],
            },
        ],
    },
    SeedServer {
        name: "Study Group",
        owner: LEO,
        roles: &[("Moderator", 0x0022_c55e, &[Kick, Ban])],
        members: &[(MAYA, Some("Moderator")), (NORA, None)],
        channels: &[
            SeedChannel {
                name: "general",
                view: &["Everyone"],
                post: &["Everyone"],
                lines: &[
                    (LEO, "Share what you're working on here."),
                    (NORA, "Linear algebra. Send help."),
                    (MAYA, "I have good notes, I'll send them."),
                ],
            },
            SeedChannel {
                name: "resources",
                view: &["Everyone"],
                post: &["Moderator"],
                lines: &[(MAYA, "Notes for chapter 3 go here soon.")],
            },
        ],
    },
];

pub(super) async fn seed(
    state: &AppState,
    auth: &dyn AuthRepo,
    passwords: &Passwords,
    ids: &Snowflake,
    password: &str,
) -> anyhow::Result<()> {
    crate::features::auth::service::validate_password(password)?;
    let mut users = Vec::new();
    for name in ["maya", "leo", "nora"] {
        let email = format!("{name}@example.test");
        let username = format!("dev_{name}");
        let user = if let Some(creds) = auth.find_credentials(&email).await? {
            ensure!(
                matches!(
                    passwords
                        .verify(password, creds.password_hash.as_deref())
                        .await?,
                    Verdict::Valid { .. }
                ),
                "{email} already exists with different credentials"
            );
            state.users.get(creds.user_id).await?
        } else {
            let hash = passwords.hash(password).await?;
            auth.create_user(ids.next_id() as i64, &email, &hash)
                .await?
        };
        if let Some(existing) = user.username {
            ensure!(existing == username, "{email} already has another username");
        } else {
            state
                .users
                .set_username(user.id, &username)
                .await
                .with_context(|| format!("claiming {username}"))?;
        }
        users.push((user.id, username));
    }

    for (a, b, lines) in [
        (
            0,
            1,
            [
                "Free for a call?",
                "Yep, just plugging in my headphones.",
                "Cool, I'll ring you in a minute.",
            ],
        ),
        (
            0,
            2,
            [
                "Which map should we play?",
                "The one with the lighthouse 🌊",
                "Good choice. I'll start a lobby.",
            ],
        ),
        (
            1,
            2,
            [
                "Game night on Friday?",
                "I'm in! Does **8 pm** work?",
                "Perfect. I'll tell Maya.",
            ],
        ),
    ] {
        let (sender, _) = &users[a];
        let (recipient, name) = &users[b];
        let dm = state.conversations.open_dm(*sender, name).await?;
        ensure!(
            dm.members.iter().any(|u| u.id == *recipient),
            "Unexpected DM recipient"
        );
        // INVARIANT: message nonces expire after a day. Preserve even edited or cleared chats.
        if dm.last_seq != 0 {
            continue;
        }
        for (i, line) in lines.into_iter().enumerate() {
            let author = if i == 1 { *recipient } else { *sender };
            state
                .messages
                .send(
                    author,
                    dm.id,
                    line.as_bytes().to_vec(),
                    &[],
                    0,
                    &format!("dev-seed-{i}"),
                )
                .await?;
        }
    }
    seed_servers(state, &users).await?;
    tracing::info!(
        "Development accounts ready: maya@example.test, leo@example.test, nora@example.test"
    );
    Ok(())
}

async fn seed_servers(state: &AppState, users: &[(i64, String)]) -> anyhow::Result<()> {
    for seed in SERVERS {
        let owner = users[seed.owner].0;
        let owned = state.servers.list(owner).await?;
        if owned
            .iter()
            .any(|s| s.is_owner && s.server.name == seed.name)
        {
            continue;
        }
        let created = state.servers.create(owner, seed.name).await?;
        let server_id = created.server.id;
        for (name, color, permissions) in seed.roles {
            let role = NewRole {
                name: (*name).into(),
                color: *color,
                permissions: permissions.to_vec().into(),
            };
            state.servers.create_role(owner, server_id, role).await?;
        }
        let roles = state.servers.list_roles(owner, server_id).await?;
        let role_id = |name: &str| {
            roles
                .iter()
                .find(|role| role.name == name)
                .map(|role| role.id)
                .with_context(|| format!("seeding role {name}"))
        };

        let invite = state.servers.invite(owner, server_id).await?;
        for (member, role) in seed.members {
            let member = users[*member].0;
            state.servers.join(member, &invite).await?;
            if let Some(role) = role {
                state
                    .servers
                    .assign_role(owner, server_id, member, role_id(role)?)
                    .await?;
            }
        }

        for channel in seed.channels {
            let ids = |names: &[&str]| -> anyhow::Result<Vec<i64>> {
                names.iter().map(|name| role_id(name)).collect()
            };
            let access = ChannelAccess {
                view_role_ids: ids(channel.view)?,
                post_role_ids: ids(channel.post)?,
            };
            let channel_id = if channel.name == created.default_channel.name {
                created.default_channel.id
            } else {
                state
                    .servers
                    .create_channel(owner, server_id, channel.name, Some(access))
                    .await?
                    .id
            };
            for (i, (author, text)) in channel.lines.iter().enumerate() {
                let message = SendChannelMessage {
                    channel_id: channel_id as u64,
                    text: (*text).into(),
                    nonce: format!("dev-seed-{i}"),
                    ..Default::default()
                };
                state
                    .channel_messages
                    .send(users[*author].0, message)
                    .await?;
            }
        }
    }
    Ok(())
}
