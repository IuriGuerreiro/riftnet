use sqlx::{Postgres, Transaction};

use super::models::{Channel, ChannelAccess, Role};
use super::permissions::{Permissions, Standing};
use super::repository::{STANDING, visible_channels};
use crate::common::error::RepoError;
use crate::features::users::image::ProfileImage;
use crate::sql;

const ROLE: &str = "SELECT id, kind, name, color, permissions, position FROM server_roles";

pub struct ServerEdit {
    pub(super) tx: Transaction<'static, Postgres>,
    pub(super) server_id: i64,
}

impl ServerEdit {
    pub async fn commit(self) -> Result<(), RepoError> {
        Ok(self.tx.commit().await?)
    }

    pub async fn standing(&mut self, user_id: i64) -> Result<Option<Standing>, RepoError> {
        let row: Option<(bool, Permissions, i32)> =
            sql!(&mut *self.tx, opt, STANDING, self.server_id, user_id)?;
        Ok(row.map(|(owner, permissions, rank)| Standing::new(owner, permissions, rank)))
    }

    pub async fn swap_image(
        &mut self,
        kind: ProfileImage,
        hash: Option<&[u8]>,
    ) -> Result<Option<Vec<u8>>, RepoError> {
        let (select, update) = match kind {
            ProfileImage::Avatar => (
                "SELECT icon_hash FROM servers WHERE id = $1",
                "UPDATE servers SET icon_hash = $2 WHERE id = $1",
            ),
            ProfileImage::Banner => (
                "SELECT banner_hash FROM servers WHERE id = $1",
                "UPDATE servers SET banner_hash = $2 WHERE id = $1",
            ),
        };
        let old = sql!(&mut *self.tx, scalar, select, self.server_id)?;
        sql!(&mut *self.tx, exec, update, self.server_id, hash)?;
        Ok(old)
    }

    pub async fn rename_server(&mut self, name: &str) -> Result<(), RepoError> {
        let sql = "UPDATE servers SET name = $2 WHERE id = $1";
        sql!(&mut *self.tx, exec, sql, self.server_id, name)?;
        Ok(())
    }

    pub async fn roles(&mut self) -> Result<Vec<Role>, RepoError> {
        let sql = format!("{ROLE} WHERE server_id = $1 ORDER BY position DESC");
        sql!(&mut *self.tx, all, &sql, self.server_id)
    }

    pub async fn role(&mut self, role_id: i64) -> Result<Option<Role>, RepoError> {
        let sql = format!("{ROLE} WHERE server_id = $1 AND id = $2");
        sql!(&mut *self.tx, opt, &sql, self.server_id, role_id)
    }

    pub async fn add_role(
        &mut self,
        id: i64,
        name: &str,
        color: i32,
        permissions: Permissions,
    ) -> Result<Role, RepoError> {
        let sql = "UPDATE server_roles SET position = position + 1
             WHERE server_id = $1 AND kind = 'custom'";
        sql!(&mut *self.tx, exec, sql, self.server_id)?;
        let sql =
            "INSERT INTO server_roles (id, server_id, kind, name, color, permissions, position)
             VALUES ($1, $2, 'custom', $3, $4, $5, 1)
             RETURNING id, kind, name, color, permissions, position";
        sql!(
            &mut *self.tx,
            one,
            sql,
            id,
            self.server_id,
            name,
            color,
            permissions
        )
    }

    pub async fn save_role(&mut self, role: &Role) -> Result<(), RepoError> {
        let sql = "UPDATE server_roles SET name = $3, color = $4, permissions = $5
             WHERE server_id = $1 AND id = $2";
        sql!(
            &mut *self.tx,
            exec,
            sql,
            self.server_id,
            role.id,
            &role.name,
            role.color,
            role.permissions
        )?;
        Ok(())
    }

    pub async fn delete_role(&mut self, role: &Role) -> Result<(), RepoError> {
        let sql = "DELETE FROM server_roles WHERE server_id = $1 AND id = $2";
        sql!(&mut *self.tx, exec, sql, self.server_id, role.id)?;
        let sql = "UPDATE server_roles SET position = position - 1
             WHERE server_id = $1 AND kind = 'custom' AND position > $2";
        sql!(&mut *self.tx, exec, sql, self.server_id, role.position)?;
        Ok(())
    }

    pub async fn order_roles(&mut self, highest_first: &[i64]) -> Result<(), RepoError> {
        let sql =
            "UPDATE server_roles r SET position = cardinality($2::bigint[]) + 1 - o.place::int
             FROM unnest($2::bigint[]) WITH ORDINALITY AS o(id, place)
             WHERE r.server_id = $1 AND r.id = o.id AND r.kind = 'custom'";
        sql!(&mut *self.tx, exec, sql, self.server_id, highest_first)?;
        Ok(())
    }

    pub async fn assign_role(&mut self, user_id: i64, role_id: i64) -> Result<(), RepoError> {
        let sql = "INSERT INTO server_member_roles (server_id, user_id, role_id)
             SELECT server_id, user_id, $3 FROM server_members
             WHERE server_id = $1 AND user_id = $2 FOR KEY SHARE
             ON CONFLICT DO NOTHING";
        sql!(&mut *self.tx, exec, sql, self.server_id, user_id, role_id)?;
        Ok(())
    }

    pub async fn unassign_role(&mut self, user_id: i64, role_id: i64) -> Result<(), RepoError> {
        let sql = "DELETE FROM server_member_roles
             WHERE server_id = $1 AND user_id = $2 AND role_id = $3";
        sql!(&mut *self.tx, exec, sql, self.server_id, user_id, role_id)?;
        Ok(())
    }

    pub async fn remove_member(&mut self, user_id: i64) -> Result<(), RepoError> {
        let sql =
            "DELETE FROM server_members WHERE server_id = $1 AND user_id = $2 AND role = 'member'";
        sql!(&mut *self.tx, exec, sql, self.server_id, user_id)?;
        Ok(())
    }

    pub async fn ban(&mut self, user_id: i64) -> Result<(), RepoError> {
        let sql = "INSERT INTO server_bans (server_id, user_id)
             SELECT $1, id FROM users WHERE id = $2 ON CONFLICT DO NOTHING";
        sql!(&mut *self.tx, exec, sql, self.server_id, user_id)?;
        Ok(())
    }

    pub async fn unban(&mut self, user_id: i64) -> Result<(), RepoError> {
        let sql = "DELETE FROM server_bans WHERE server_id = $1 AND user_id = $2";
        sql!(&mut *self.tx, exec, sql, self.server_id, user_id)?;
        Ok(())
    }

    pub async fn invite(&mut self, candidate: &str) -> Result<String, RepoError> {
        let sql = "INSERT INTO server_invites (server_id, token) VALUES ($1, $2)
             ON CONFLICT (server_id) DO UPDATE SET token = server_invites.token
             RETURNING token";
        sql!(&mut *self.tx, scalar, sql, self.server_id, candidate)
    }

    pub async fn revoke_invite(&mut self) -> Result<(), RepoError> {
        let sql = "DELETE FROM server_invites WHERE server_id = $1";
        sql!(&mut *self.tx, exec, sql, self.server_id)?;
        Ok(())
    }

    pub async fn count_channels(&mut self) -> Result<i64, RepoError> {
        let sql = "SELECT count(*) FROM server_channels WHERE server_id = $1";
        sql!(&mut *self.tx, scalar, sql, self.server_id)
    }

    pub async fn channel(
        &mut self,
        user_id: i64,
        channel_id: i64,
    ) -> Result<Option<Channel>, RepoError> {
        let rows =
            visible_channels(&mut *self.tx, self.server_id, user_id, Some(channel_id)).await?;
        Ok(rows.into_iter().next())
    }

    pub async fn add_channel(&mut self, id: i64, name: &str) -> Result<(), RepoError> {
        let sql = "INSERT INTO server_channels (id, server_id, name) VALUES ($1, $2, $3)";
        sql!(&mut *self.tx, exec, sql, id, self.server_id, name)?;
        Ok(())
    }

    pub async fn rename_channel(&mut self, id: i64, name: &str) -> Result<(), RepoError> {
        let sql = "UPDATE server_channels SET name = $3 WHERE server_id = $1 AND id = $2";
        sql!(&mut *self.tx, exec, sql, self.server_id, id, name)?;
        Ok(())
    }

    pub async fn delete_channel(&mut self, id: i64) -> Result<(), RepoError> {
        let sql = "DELETE FROM server_channels WHERE server_id = $1 AND id = $2";
        sql!(&mut *self.tx, exec, sql, self.server_id, id)?;
        Ok(())
    }

    pub async fn set_access(
        &mut self,
        channel_id: i64,
        access: &ChannelAccess,
    ) -> Result<bool, RepoError> {
        let sql = "DELETE FROM server_channel_access WHERE server_id = $1 AND channel_id = $2";
        sql!(&mut *self.tx, exec, sql, self.server_id, channel_id)?;
        let mut viewers = [&access.view_role_ids[..], &access.post_role_ids].concat();
        viewers.sort_unstable();
        viewers.dedup();
        let sql = "INSERT INTO server_channel_access (server_id, channel_id, role_id, can_post)
             SELECT server_id, $2, id, id = ANY($4) FROM server_roles
             WHERE server_id = $1 AND id = ANY($3) AND kind <> 'admin'";
        let saved = sql!(
            &mut *self.tx,
            exec,
            sql,
            self.server_id,
            channel_id,
            &viewers,
            &access.post_role_ids
        )?;
        Ok(saved.rows_affected() == viewers.len() as u64)
    }
}
