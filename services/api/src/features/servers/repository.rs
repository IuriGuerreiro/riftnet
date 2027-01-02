use std::collections::HashMap;

use sqlx::{PgExecutor, PgPool};

use super::edit::ServerEdit;
use super::models::{
    Author, Channel, ChannelGrant, JoinOutcome, LeaveOutcome, Role, Server, ServerMember,
    ServerMembership,
};
use super::permissions::{Permissions, Standing};
use crate::common::error::RepoError;
use crate::sql;

pub(super) const STANDING: &str =
    "SELECT m.role = 'owner', COALESCE(bit_or(r.permissions), 0), COALESCE(max(r.position), 0)
     FROM server_members m
     LEFT JOIN server_member_grants g ON g.server_id = m.server_id AND g.user_id = m.user_id
     LEFT JOIN server_roles r ON r.server_id = g.server_id AND r.id = g.role_id
     WHERE m.server_id = $1 AND m.user_id = $2 GROUP BY m.role";

pub(super) async fn visible_channels(
    db: impl PgExecutor<'_>,
    server_id: i64,
    user_id: i64,
    channel_id: Option<i64>,
) -> Result<Vec<Channel>, RepoError> {
    let sql =
        "SELECT c.id, c.name, c.category_id::text AS category_id, bool_or(g.can_post) AS can_post,
             ARRAY(SELECT a.role_id FROM server_channel_access a
                   WHERE a.channel_id = c.id ORDER BY a.role_id) AS view_role_ids,
             ARRAY(SELECT a.role_id FROM server_channel_access a
                   WHERE a.channel_id = c.id AND a.can_post ORDER BY a.role_id) AS post_role_ids
         FROM server_channel_grants g JOIN server_channels c ON c.id = g.channel_id
         WHERE g.server_id = $1 AND g.user_id = $2 AND ($3::bigint IS NULL OR g.channel_id = $3)
         GROUP BY c.id ORDER BY c.position, c.id";
    sql!(db, all, sql, server_id, user_id, channel_id)
}

#[derive(derive_more::Constructor)]
pub struct PgServerRepo {
    pub(super) pool: PgPool,
}

impl PgServerRepo {
    pub async fn edit(
        &self,
        server_id: i64,
        user_id: i64,
    ) -> Result<Option<(ServerEdit, Standing)>, RepoError> {
        let mut tx = self.pool.begin().await?;
        // INVARIANT: this lock serializes management, so a permission check holds until commit.
        let sql = "SELECT s.id FROM servers s JOIN server_members m ON m.server_id = s.id
             WHERE s.id = $1 AND m.user_id = $2 FOR NO KEY UPDATE OF s FOR SHARE OF m";
        let member: Option<i64> = sql!(&mut *tx, scalar_opt, sql, server_id, user_id)?;
        if member.is_none() {
            return Ok(None);
        }
        let mut edit = ServerEdit { tx, server_id };
        let standing = edit.standing(user_id).await?;
        Ok(standing.map(|standing| (edit, standing)))
    }

    pub async fn standing(
        &self,
        server_id: i64,
        user_id: i64,
    ) -> Result<Option<Standing>, RepoError> {
        let row: Option<(bool, Permissions, i32)> =
            sql!(&self.pool, opt, STANDING, server_id, user_id)?;
        Ok(row.map(|(owner, permissions, rank)| Standing::new(owner, permissions, rank)))
    }

    pub async fn roles(&self, server_id: i64) -> Result<Vec<Role>, RepoError> {
        let sql = "SELECT id, kind, name, color, permissions, position FROM server_roles
             WHERE server_id = $1 ORDER BY position DESC";
        sql!(&self.pool, all, sql, server_id)
    }

    pub async fn list_bans(
        &self,
        server_id: i64,
        after_id: i64,
    ) -> Result<Vec<ServerMember>, RepoError> {
        let sql =
            "SELECT u.id, COALESCE(NULLIF(u.display_name, ''), u.username, 'Unknown user') AS name,
             NULL AS nickname, NULL::integer AS name_color, false AS is_owner, '{}'::bigint[] AS role_ids
             FROM server_bans b JOIN users u ON u.id = b.user_id
             WHERE b.server_id = $1 AND b.user_id > $2 ORDER BY b.user_id LIMIT 101";
        sql!(&self.pool, all, sql, server_id, after_id)
    }

    pub async fn leave(&self, user_id: i64, server_id: i64) -> Result<LeaveOutcome, RepoError> {
        let sql = "WITH membership AS (
                SELECT role FROM server_members WHERE server_id = $1 AND user_id = $2 FOR UPDATE
             ), removed AS (
                DELETE FROM server_members WHERE server_id = $1 AND user_id = $2
                AND role = 'member' AND EXISTS (SELECT 1 FROM membership)
             )
             SELECT role FROM membership";
        let role: Option<String> = sql!(&self.pool, scalar_opt, sql, server_id, user_id)?;
        Ok(match role.as_deref() {
            Some("member") => LeaveOutcome::Left,
            Some(_) => LeaveOutcome::Owner,
            None => LeaveOutcome::NotFound,
        })
    }

    pub async fn list_members(
        &self,
        user_id: i64,
        server_id: i64,
        after_id: i64,
    ) -> Result<Option<Vec<ServerMember>>, RepoError> {
        let mut tx = self.pool.begin().await?;
        let sql =
            "SELECT user_id FROM server_members WHERE server_id = $1 AND user_id = $2 FOR SHARE";
        let member: Option<i64> = sql!(&mut *tx, scalar_opt, sql, server_id, user_id)?;
        if member.is_none() {
            return Ok(None);
        }
        let sql =
            "SELECT u.id, COALESCE(m.nickname, NULLIF(u.display_name, ''), u.username, 'Unknown user') AS name,
             m.nickname, u.name_color,
             m.role = 'owner' AS is_owner,
             ARRAY(SELECT r.role_id FROM server_member_roles r WHERE r.server_id = m.server_id
                   AND r.user_id = m.user_id ORDER BY r.role_id) AS role_ids
             FROM server_members m JOIN users u ON u.id = m.user_id
             WHERE m.server_id = $1 AND m.user_id > $2 ORDER BY m.user_id LIMIT 101";
        let rows = sql!(&mut *tx, all, sql, server_id, after_id)?;
        tx.commit().await?;
        Ok(Some(rows))
    }

    pub async fn set_nickname(
        &self,
        server_id: i64,
        user_id: i64,
        nickname: Option<&str>,
    ) -> Result<bool, RepoError> {
        let sql = "UPDATE server_members SET nickname = $3 WHERE server_id = $1 AND user_id = $2";
        let done = sql!(&self.pool, exec, sql, server_id, user_id, nickname)?;
        Ok(done.rows_affected() > 0)
    }

    pub async fn create(
        &self,
        user_id: i64,
        server_id: i64,
        channel_id: i64,
        admin_role_id: i64,
        name: &str,
    ) -> Result<(), RepoError> {
        let mut transaction = self.pool.begin().await.map_err(RepoError::from)?;
        let sql = "INSERT INTO servers (id, name) VALUES ($1, $2)";
        sql!(&mut *transaction, exec, sql, server_id, name)?;
        let sql = "INSERT INTO server_members (server_id, user_id, role) VALUES ($1, $2, 'owner')";
        sql!(&mut *transaction, exec, sql, server_id, user_id)?;
        let sql = "INSERT INTO server_channels (id, server_id, name) VALUES ($1, $2, $3)";
        sql!(
            &mut *transaction,
            exec,
            sql,
            channel_id,
            server_id,
            "general"
        )?;
        let sql = "INSERT INTO server_roles (id, server_id, kind, name, permissions, position)
             VALUES ($1, $1, 'everyone', 'Everyone', 0, 0), ($2, $1, 'admin', 'Admin', $3, 1000)";
        sql!(
            &mut *transaction,
            exec,
            sql,
            server_id,
            admin_role_id,
            Permissions::ALL
        )?;
        let sql = "INSERT INTO server_channel_access (server_id, channel_id, role_id, can_post)
             VALUES ($1, $2, $1, TRUE)";
        sql!(&mut *transaction, exec, sql, server_id, channel_id)?;
        transaction.commit().await.map_err(RepoError::from)?;

        Ok(())
    }

    pub async fn list(&self, user_id: i64) -> Result<Vec<ServerMembership>, RepoError> {
        #[derive(sqlx::FromRow)]
        struct MembershipRow {
            id: i64,
            name: String,
            icon_hash: Option<String>,
            banner_hash: Option<String>,
            nickname: Option<String>,
            owner: bool,
            permissions: Permissions,
            rank: i32,
        }
        let sql = "SELECT s.id, s.name, encode(s.icon_hash, 'hex') AS icon_hash,
                 encode(s.banner_hash, 'hex') AS banner_hash, m.nickname, m.role = 'owner' AS owner,
                 COALESCE(bit_or(r.permissions), 0) AS permissions, COALESCE(max(r.position), 0) AS rank
             FROM server_members m JOIN servers s ON s.id = m.server_id
             LEFT JOIN server_member_grants g ON g.server_id = m.server_id AND g.user_id = m.user_id
             LEFT JOIN server_roles r ON r.server_id = g.server_id AND r.id = g.role_id
             WHERE m.user_id = $1 GROUP BY s.id, m.role, m.nickname ORDER BY s.id";
        let rows: Vec<MembershipRow> = sql!(&self.pool, all, sql, user_id)?;
        Ok(rows
            .into_iter()
            .map(|row| {
                let standing = Standing::new(row.owner, row.permissions, row.rank);
                ServerMembership {
                    server: Server {
                        id: row.id,
                        name: row.name,
                    },
                    icon_hash: row.icon_hash,
                    banner_hash: row.banner_hash,
                    nickname: row.nickname,
                    is_owner: standing.is_owner,
                    permissions: standing.permissions,
                    rank: standing.rank,
                }
            })
            .collect())
    }

    pub async fn member_images(
        &self,
        server_id: i64,
        user_id: i64,
    ) -> Result<Option<(Option<String>, Option<String>)>, RepoError> {
        let sql = "SELECT encode(s.icon_hash, 'hex'), encode(s.banner_hash, 'hex')
                   FROM servers s JOIN server_members m ON m.server_id = s.id
                   WHERE s.id = $1 AND m.user_id = $2";
        sql!(&self.pool, opt, sql, server_id, user_id)
    }

    pub async fn channels(&self, server_id: i64, user_id: i64) -> Result<Vec<Channel>, RepoError> {
        visible_channels(&self.pool, server_id, user_id, None).await
    }

    pub async fn channel_grant(
        &self,
        user_id: i64,
        channel_id: i64,
    ) -> Result<Option<ChannelGrant>, RepoError> {
        let sql = "SELECT server_id, bool_or(can_post) AS can_post FROM server_channel_grants
             WHERE channel_id = $1 AND user_id = $2 GROUP BY server_id";
        sql!(&self.pool, opt, sql, channel_id, user_id)
    }

    pub async fn channel_viewer_ids(&self, channel_id: i64) -> Result<Vec<i64>, RepoError> {
        let sql = "SELECT DISTINCT user_id FROM server_channel_grants WHERE channel_id = $1";
        sql!(&self.pool, scalar_all, sql, channel_id)
    }

    pub async fn join(&self, user_id: i64, token: &str) -> Result<JoinOutcome, RepoError> {
        let mut tx = self.pool.begin().await?;
        let sql = "SELECT s.id, s.name FROM server_invites i JOIN servers s ON s.id = i.server_id
             WHERE i.token = $1 FOR SHARE OF s FOR KEY SHARE OF i";
        let invited: Option<(i64, String)> = sql!(&mut *tx, opt, sql, token)?;
        let Some((server_id, name)) = invited else {
            return Ok(JoinOutcome::NotFound);
        };
        let sql = "SELECT EXISTS(SELECT 1 FROM server_bans WHERE server_id = $1 AND user_id = $2)";
        let banned: bool = sql!(&mut *tx, scalar, sql, server_id, user_id)?;
        if banned {
            return Ok(JoinOutcome::Banned);
        }
        let sql = "INSERT INTO server_members (server_id, user_id, role) VALUES ($1, $2, 'member')
             ON CONFLICT (server_id, user_id) DO NOTHING";
        sql!(&mut *tx, exec, sql, server_id, user_id)?;
        tx.commit().await?;
        Ok(JoinOutcome::Joined(Server {
            id: server_id,
            name,
        }))
    }

    pub async fn authors(
        &self,
        server_id: i64,
        ids: &[i64],
    ) -> Result<HashMap<i64, Author>, RepoError> {
        if ids.is_empty() {
            return Ok(HashMap::new());
        }
        let sql = "SELECT u.id, u.is_bot,
                 COALESCE(m.nickname, NULLIF(u.display_name, ''), u.username, 'Unknown user') AS name
             FROM users u LEFT JOIN server_members m ON m.user_id = u.id AND m.server_id = $1
             WHERE u.id = ANY($2)";
        let authors: Vec<Author> = sql!(&self.pool, all, sql, server_id, ids)?;
        Ok(authors.into_iter().map(|a| (a.id, a)).collect())
    }

    pub async fn member_ids(&self, server_id: i64) -> Result<Vec<i64>, RepoError> {
        let sql = "SELECT user_id FROM server_members WHERE server_id = $1";
        sql!(&self.pool, scalar_all, sql, server_id)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::common::db::tests::{with_database, with_database_through};
    use crate::features::servers::service::ServerService;
    use common::snowflake::Snowflake;
    use std::sync::Arc;

    #[tokio::test]
    #[ignore = "requires local Postgres"]
    async fn channel_management_and_member_visibility() {
        with_database(verify_channel_management).await;
    }

    async fn verify_channel_management(pool: PgPool, _: &str) -> anyhow::Result<()> {
        sqlx::query("INSERT INTO users (id, legacy_identity_id, username) VALUES (1, 'owner', 'owner'), (2, 'member', 'member'), (3, 'outsider', 'outsider')")
            .execute(&pool).await?;
        let repo = Arc::new(PgServerRepo::new(pool.clone()));
        repo.create(1, 10, 11, 12, "First").await?;
        repo.create(3, 20, 21, 22, "Other").await?;
        sqlx::query("INSERT INTO server_members VALUES (10, 2, 'member')")
            .execute(&pool)
            .await?;
        let service = ServerService::new(
            repo.clone(),
            Arc::new(Snowflake::new(999)),
            Arc::new(crate::common::events::tests::FakeEvents::<()>::new(|_| {
                None
            })),
        );
        let channel = service.create_channel(1, 10, "  planning  ", None).await?;
        assert_eq!(channel.name, "planning");
        assert!(matches!(
            service.create_channel(2, 10, "denied", None).await,
            Err(crate::common::error::ApiError::Forbidden { .. })
        ));
        assert!(matches!(
            service
                .update_channel(2, 10, channel.id, "denied", None)
                .await,
            Err(crate::common::error::ApiError::Forbidden { .. })
        ));
        assert!(matches!(
            service
                .update_channel(1, 10, 21, "cross-server", None)
                .await,
            Err(crate::common::error::ApiError::Missing { .. })
        ));
        let renamed = service
            .update_channel(1, 10, channel.id, "roadmap", None)
            .await?;
        assert_eq!(renamed.name, "roadmap");
        assert!(matches!(
            service.create_channel(1, 10, "roadmap", None).await,
            Err(crate::common::error::ApiError::Conflict {
                code: "channel_name_taken",
                ..
            })
        ));
        for name in ["".into(), " ".into(), "a".repeat(101), "bad\0name".into()] {
            assert!(service.create_channel(1, 10, &name, None).await.is_err());
        }
        assert!(
            service
                .create_channel(1, 10, &"é".repeat(100), None)
                .await
                .is_ok()
        );
        let members = service.list_members(2, 10, 0).await?;
        assert_eq!(members.len(), 2);
        assert_eq!(members[0].name, "owner");
        assert!(members[0].is_owner);
        assert!(!members[1].is_owner);
        assert_eq!(service.list_members(2, 10, 1).await?[0].id, 2);
        assert!(matches!(
            service.list_members(3, 10, 0).await,
            Err(crate::common::error::ApiError::NotFound)
        ));
        sqlx::query("INSERT INTO server_channels (id, server_id, name) SELECT 1000 + n, 10, 'channel-' || n FROM generate_series(1, 96) n")
            .execute(&pool).await?;
        let (first, second) = tokio::join!(
            service.create_channel(1, 10, "last-one", None),
            service.create_channel(1, 10, "last-two", None)
        );
        assert_eq!(usize::from(first.is_ok()) + usize::from(second.is_ok()), 1);
        let count: i64 =
            sqlx::query_scalar("SELECT count(*) FROM server_channels WHERE server_id = 10")
                .fetch_one(&pool)
                .await?;
        assert_eq!(count, 100);
        assert!(matches!(
            service.ban_member(2, 10, 1).await,
            Err(crate::common::error::ApiError::Forbidden { .. })
        ));
        assert!(matches!(
            service.ban_member(3, 10, 2).await,
            Err(crate::common::error::ApiError::NotFound)
        ));
        assert!(matches!(
            service.ban_member(1, 10, 1).await,
            Err(crate::common::error::ApiError::Conflict {
                code: "owner_cannot_be_banned",
                ..
            })
        ));
        assert!(matches!(
            service.leave(1, 10).await,
            Err(crate::common::error::ApiError::Conflict {
                code: "owner_cannot_leave",
                ..
            })
        ));
        service.ban_member(1, 10, 2).await?;
        service.ban_member(1, 10, 2).await?;
        assert!(repo.channel_grant(2, 11).await?.is_none());
        assert!(service.list_channels(2, 10).await.is_err());
        assert!(repo.list_members(2, 10, 0).await?.is_none());
        let invite = service.invite(1, 10).await?;
        assert!(matches!(
            service.join(2, &invite).await,
            Err(crate::common::error::ApiError::Conflict {
                code: "server_banned",
                ..
            })
        ));
        assert!(matches!(
            service.unban_member(2, 10, 2).await,
            Err(crate::common::error::ApiError::NotFound)
        ));
        assert!(matches!(
            service.list_bans(2, 10, 0).await,
            Err(crate::common::error::ApiError::NotFound)
        ));
        assert_eq!(service.list_bans(1, 10, 0).await?[0].id, 2);
        service.unban_member(1, 10, 2).await?;
        service.unban_member(1, 10, 2).await?;
        service.join(2, &invite).await?;
        assert!(repo.channel_grant(2, 11).await?.is_some());
        service.leave(2, 10).await?;
        assert!(repo.channel_grant(2, 11).await?.is_none());
        assert!(repo.channel_grant(1, 11).await?.is_some());
        service.unban_member(1, 10, 2).await?;
        let (banned, joined) =
            tokio::join!(service.ban_member(1, 10, 2), service.join(2, &invite),);
        banned?;
        if let Err(error) = joined {
            assert!(matches!(
                error,
                crate::common::error::ApiError::Conflict {
                    code: "server_banned",
                    ..
                }
            ));
        }
        assert!(repo.channel_grant(2, 11).await?.is_none());
        assert!(matches!(
            service.join(2, &invite).await,
            Err(crate::common::error::ApiError::Conflict {
                code: "server_banned",
                ..
            })
        ));
        Ok(())
    }

    #[tokio::test]
    #[ignore = "requires local Postgres"]
    async fn server_names_round_trip_as_bound_sql_parameters() {
        with_database(verify_server_name_binding).await;
    }

    async fn verify_server_name_binding(pool: PgPool, _: &str) -> anyhow::Result<()> {
        sqlx::query("INSERT INTO users (id, legacy_identity_id) VALUES (1, 'owner')")
            .execute(&pool)
            .await?;
        let repo = PgServerRepo::new(pool);
        let name = r#"O'Brien's "Studio" • $1; 100%_live \ archive"#;
        repo.create(1, 10, 11, 12, "Original").await?;
        repo.create(1, 20, 21, 22, name).await?;

        let memberships = repo.list(1).await?;
        let servers: Vec<_> = memberships
            .iter()
            .map(|m| (m.server.id, m.server.name.as_str()))
            .collect();
        assert_eq!(servers, [(10, "Original"), (20, name)]);
        Ok(())
    }

    #[tokio::test]
    #[ignore = "requires local Postgres"]
    async fn existing_servers_gain_roles_and_stay_open() {
        with_database_through(18, verify_role_migration).await;
    }

    async fn verify_role_migration(pool: PgPool, _: &str) -> anyhow::Result<()> {
        sqlx::raw_sql(
            "INSERT INTO users (id, legacy_identity_id) VALUES (1, 'owner'), (2, 'member');
             INSERT INTO servers VALUES (10, 'First'), (20, 'Second'), (30, 'No channels');
             INSERT INTO server_members VALUES (10, 1, 'owner'), (10, 2, 'member'), (20, 2, 'owner'), (30, 1, 'owner');
             INSERT INTO server_channels VALUES (11, 10, 'general'), (12, 10, 'games'), (21, 20, 'general')",
        )
        .execute(&pool)
        .await?;
        sqlx::migrate!("./migrations").run(&pool).await?;
        let repo = PgServerRepo::new(pool);
        for server_id in [10, 20, 30] {
            let names: Vec<_> = repo.roles(server_id).await?;
            let names: Vec<_> = names.into_iter().map(|role| role.name).collect();
            assert_eq!(names, ["Admin", "Everyone"]);
        }
        let channels = repo.channels(10, 2).await?;
        assert_eq!(channels.len(), 2);
        assert!(channels.iter().all(|channel| channel.can_post));
        assert!(repo.channels(20, 1).await?.is_empty());
        let standing = repo.standing(10, 2).await?.unwrap();
        assert_eq!(
            (standing.permissions, standing.rank),
            (Permissions::default(), 0)
        );
        Ok(())
    }

    #[tokio::test]
    #[ignore = "requires local Postgres"]
    async fn invite_join_waits_for_pending_ban() {
        with_database(verify_pending_ban).await;
    }

    async fn verify_pending_ban(pool: PgPool, database: &str) -> anyhow::Result<()> {
        sqlx::query(
            "INSERT INTO users (id, legacy_identity_id) VALUES (1, 'owner'), (2, 'member')",
        )
        .execute(&pool)
        .await?;
        let repo = Arc::new(PgServerRepo::new(pool.clone()));
        repo.create(1, 10, 11, 12, "Server").await?;
        let service = Arc::new(ServerService::new(
            repo.clone(),
            Arc::new(Snowflake::new(999)),
            Arc::new(crate::common::events::tests::FakeEvents::<()>::new(|_| {
                None
            })),
        ));
        let invite = service.invite(1, 10).await?;
        assert!(matches!(
            repo.join(2, &invite).await?,
            JoinOutcome::Joined(_)
        ));
        let mut blocker = pool.begin().await?;
        sqlx::query(
            "SELECT user_id FROM server_members WHERE server_id = 10 AND user_id = 2 FOR UPDATE",
        )
        .execute(&mut *blocker)
        .await?;
        let banning_service = service.clone();
        let banning = tokio::spawn(async move { banning_service.ban_member(1, 10, 2).await });
        wait_for_query_lock(&pool, database, "DELETE FROM server_members").await?;
        let joining_repo = repo.clone();
        let joining = tokio::spawn(async move { joining_repo.join(2, &invite).await });
        wait_for_query_lock(&pool, database, "FROM server_invites i JOIN servers").await?;
        anyhow::ensure!(
            !joining.is_finished(),
            "invite joined before the pending ban committed"
        );
        blocker.commit().await?;
        banning.await??;
        assert!(matches!(joining.await??, JoinOutcome::Banned));
        assert!(repo.channel_grant(2, 11).await?.is_none());
        Ok(())
    }
    async fn wait_for_query_lock(
        pool: &PgPool,
        database: &str,
        fragment: &str,
    ) -> anyhow::Result<()> {
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(10);
        loop {
            let waiting: bool = sqlx::query_scalar(
                "SELECT EXISTS(SELECT 1 FROM pg_stat_activity
                 WHERE datname = $1 AND wait_event_type = 'Lock'
                 AND position($2 in query) > 0)",
            )
            .bind(database)
            .bind(fragment)
            .fetch_one(pool)
            .await?;
            if waiting {
                return Ok(());
            }
            anyhow::ensure!(
                std::time::Instant::now() < deadline,
                "query did not reach its expected row lock: {fragment}"
            );
            tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        }
    }
}
