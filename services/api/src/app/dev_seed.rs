use anyhow::{Context, ensure};
use common::snowflake::Snowflake;

use super::AppState;
use crate::features::auth::passwords::{Passwords, Verdict};
use crate::features::auth::repository::AuthRepo;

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
    tracing::info!(
        "Development accounts ready: maya@example.test, leo@example.test, nora@example.test"
    );
    Ok(())
}
