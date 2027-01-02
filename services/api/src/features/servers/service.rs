use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use common::snowflake::Snowflake;
use rand::{RngCore, rngs::OsRng};
use std::sync::Arc;

use super::edit::ServerEdit;
use super::models::{
    Channel, ChannelAccess, CreatedServer, JoinOutcome, LeaveOutcome, Server, ServerMember,
    ServerMembership,
};
use super::permissions::{Permission, Standing};
use super::repository::PgServerRepo;
use crate::common::error::{ApiError, RepoError};
use crate::common::events::EventBus;
use crate::features::users::service::{MAX_DISPLAY_NAME_CHARS, clean_text};
use crate::notify;
use protocol::v1::{ServerRemoved, ServerUpdated, envelope::Payload};

const DEFAULT_CHANNEL_NAME: &str = "general";
const MAX_CHANNELS: i64 = 100;

#[derive(derive_more::Constructor)]
pub struct ServerService {
    pub(super) repo: Arc<PgServerRepo>,
    pub(super) ids: Arc<Snowflake>,
    events: Arc<dyn EventBus>,
}

impl ServerService {
    pub(super) async fn edit(
        &self,
        user_id: i64,
        server_id: i64,
        needed: Permission,
    ) -> Result<(ServerEdit, Standing), ApiError> {
        let (edit, standing) = self
            .repo
            .edit(server_id, user_id)
            .await?
            .ok_or(ApiError::NotFound)?;
        require(&standing, needed)?;
        Ok((edit, standing))
    }

    pub(super) async fn finish(&self, edit: ServerEdit, server_id: i64) -> Result<(), ApiError> {
        edit.commit().await?;
        self.notify_updated(server_id).await;
        Ok(())
    }

    pub async fn create(&self, user_id: i64, name: &str) -> Result<CreatedServer, ApiError> {
        let name = server_name(name)?;
        let server_id = self.ids.next_id() as i64;
        let channel_id = self.ids.next_id() as i64;
        let admin_role_id = self.ids.next_id() as i64;
        self.repo
            .create(user_id, server_id, channel_id, admin_role_id, name)
            .await?;
        Ok(CreatedServer {
            server: Server {
                id: server_id,
                name: name.into(),
            },
            default_channel: Channel {
                category_id: None,
                id: channel_id,
                name: DEFAULT_CHANNEL_NAME.into(),
                can_post: true,
                view_role_ids: vec![server_id],
                post_role_ids: vec![server_id],
            },
        })
    }

    pub async fn rename(
        &self,
        user_id: i64,
        server_id: i64,
        name: &str,
    ) -> Result<Server, ApiError> {
        let name = server_name(name)?;
        let (mut edit, _) = self
            .edit(user_id, server_id, Permission::ManageServer)
            .await?;
        edit.rename_server(name).await?;
        self.finish(edit, server_id).await?;
        Ok(Server {
            id: server_id,
            name: name.into(),
        })
    }

    pub async fn create_channel(
        &self,
        user_id: i64,
        server_id: i64,
        name: &str,
        access: Option<ChannelAccess>,
    ) -> Result<Channel, ApiError> {
        self.create_channel_in(user_id, server_id, name, access, None)
            .await
    }

    pub async fn create_channel_in(
        &self,
        user_id: i64,
        server_id: i64,
        name: &str,
        access: Option<ChannelAccess>,
        category: Option<i64>,
    ) -> Result<Channel, ApiError> {
        let name = channel_name(name)?;
        let (mut edit, _) = self
            .edit(user_id, server_id, Permission::ManageChannels)
            .await?;
        if edit.count_channels().await? >= MAX_CHANNELS {
            return Err(ApiError::conflict(
                "channel_limit",
                "A server can have up to 100 text channels",
            ));
        }
        let channel_id = self.ids.next_id() as i64;
        edit.add_channel(channel_id, name)
            .await
            .map_err(channel_error)?;
        if let Some(category) = category {
            super::layout::assign_new(&mut edit, channel_id, category).await?;
        }
        let access = access.unwrap_or_else(|| ChannelAccess {
            view_role_ids: vec![server_id],
            post_role_ids: vec![server_id],
        });
        set_access(&mut edit, channel_id, &access).await?;
        self.finish_channel(edit, user_id, server_id, channel_id)
            .await
    }

    pub async fn update_channel(
        &self,
        user_id: i64,
        server_id: i64,
        channel_id: i64,
        name: &str,
        access: Option<ChannelAccess>,
    ) -> Result<Channel, ApiError> {
        let name = channel_name(name)?;
        let (mut edit, _) = self
            .edit(user_id, server_id, Permission::ManageChannels)
            .await?;
        edit.channel(user_id, channel_id)
            .await?
            .ok_or_else(channel_not_found)?;
        edit.rename_channel(channel_id, name)
            .await
            .map_err(channel_error)?;
        if let Some(access) = access {
            set_access(&mut edit, channel_id, &access).await?;
        }
        self.finish_channel(edit, user_id, server_id, channel_id)
            .await
    }

    async fn finish_channel(
        &self,
        mut edit: ServerEdit,
        user_id: i64,
        server_id: i64,
        channel_id: i64,
    ) -> Result<Channel, ApiError> {
        let channel = edit.channel(user_id, channel_id).await?.ok_or_else(|| {
            ApiError::conflict(
                "channel_access_lost",
                "You'd lose access to this channel. Include one of your own roles",
            )
        })?;
        self.finish(edit, server_id).await?;
        Ok(channel)
    }

    pub async fn delete_channel(
        &self,
        user_id: i64,
        server_id: i64,
        channel_id: i64,
    ) -> Result<(), ApiError> {
        let (mut edit, _) = self
            .edit(user_id, server_id, Permission::ManageChannels)
            .await?;
        edit.channel(user_id, channel_id)
            .await?
            .ok_or_else(channel_not_found)?;
        edit.delete_channel(channel_id).await?;
        self.finish(edit, server_id).await
    }

    pub async fn list_members(
        &self,
        user_id: i64,
        server_id: i64,
        after_id: i64,
    ) -> Result<Vec<ServerMember>, ApiError> {
        require_cursor(after_id)?;
        self.repo
            .list_members(user_id, server_id, after_id)
            .await?
            .ok_or(ApiError::NotFound)
    }

    pub async fn kick_member(
        &self,
        actor_id: i64,
        server_id: i64,
        user_id: i64,
    ) -> Result<(), ApiError> {
        let (mut edit, standing) = self.edit(actor_id, server_id, Permission::Kick).await?;
        let target = edit.standing(user_id).await?.ok_or_else(member_not_found)?;
        require_above(&standing, &target)?;
        self.finish_removal(edit, user_id, server_id).await
    }

    pub async fn ban_member(
        &self,
        actor_id: i64,
        server_id: i64,
        user_id: i64,
    ) -> Result<(), ApiError> {
        let (mut edit, standing) = self.edit(actor_id, server_id, Permission::Ban).await?;
        if let Some(target) = edit.standing(user_id).await? {
            if target.is_owner {
                return Err(ApiError::conflict(
                    "owner_cannot_be_banned",
                    "The server owner cannot be banned",
                ));
            }
            require_above(&standing, &target)?;
        }
        edit.ban(user_id).await?;
        self.finish_removal(edit, user_id, server_id).await
    }

    async fn finish_removal(
        &self,
        mut edit: ServerEdit,
        user_id: i64,
        server_id: i64,
    ) -> Result<(), ApiError> {
        edit.remove_member(user_id).await?;
        edit.commit().await?;
        self.notify_removed(user_id, server_id).await;
        self.notify_updated(server_id).await;
        Ok(())
    }

    pub async fn unban_member(
        &self,
        actor_id: i64,
        server_id: i64,
        user_id: i64,
    ) -> Result<(), ApiError> {
        let (mut edit, _) = self.edit(actor_id, server_id, Permission::Ban).await?;
        edit.unban(user_id).await?;
        self.finish(edit, server_id).await
    }

    pub async fn list_bans(
        &self,
        user_id: i64,
        server_id: i64,
        after_id: i64,
    ) -> Result<Vec<ServerMember>, ApiError> {
        require_cursor(after_id)?;
        require(&self.standing(user_id, server_id).await?, Permission::Ban)?;
        Ok(self.repo.list_bans(server_id, after_id).await?)
    }

    pub(super) async fn standing(
        &self,
        user_id: i64,
        server_id: i64,
    ) -> Result<Standing, ApiError> {
        self.repo
            .standing(server_id, user_id)
            .await?
            .ok_or(ApiError::NotFound)
    }

    pub async fn leave(&self, user_id: i64, server_id: i64) -> Result<(), ApiError> {
        match self.repo.leave(user_id, server_id).await? {
            LeaveOutcome::Left => {
                self.notify_removed(user_id, server_id).await;
                self.notify_updated(server_id).await;
            }
            LeaveOutcome::Owner => {
                return Err(ApiError::conflict(
                    "owner_cannot_leave",
                    "The server owner cannot leave",
                ));
            }
            LeaveOutcome::NotFound => return Err(ApiError::NotFound),
        }
        Ok(())
    }

    pub async fn set_nickname(
        &self,
        user_id: i64,
        server_id: i64,
        raw: &str,
    ) -> Result<(), ApiError> {
        let nickname = clean_text(Some(raw), MAX_DISPLAY_NAME_CHARS, false, "invalid_nickname")?;
        if !self
            .repo
            .set_nickname(server_id, user_id, nickname.flatten())
            .await?
        {
            return Err(ApiError::NotFound);
        }
        self.notify_updated(server_id).await;
        Ok(())
    }

    async fn notify_removed(&self, user_id: i64, server_id: i64) {
        let payload = Payload::ServerRemoved(ServerRemoved {
            server_id: server_id as u64,
        });
        notify!(
            self.events,
            &[user_id],
            payload,
            "server removal notification failed"
        );
    }

    pub async fn notify_updated(&self, server_id: i64) {
        let payload = Payload::ServerUpdated(ServerUpdated {
            server_id: server_id as u64,
        });
        match self.repo.member_ids(server_id).await {
            Ok(members) => notify!(
                self.events,
                &members,
                payload,
                "server update notification failed"
            ),
            Err(error) => {
                tracing::warn!(%error, server.id = server_id, "server update audience failed");
            }
        }
    }

    pub async fn list(&self, user_id: i64) -> Result<Vec<ServerMembership>, ApiError> {
        Ok(self.repo.list(user_id).await?)
    }

    pub async fn list_channels(
        &self,
        user_id: i64,
        server_id: i64,
    ) -> Result<Vec<Channel>, ApiError> {
        self.standing(user_id, server_id).await?;
        Ok(self.repo.channels(server_id, user_id).await?)
    }

    pub async fn invite(&self, user_id: i64, server_id: i64) -> Result<String, ApiError> {
        let mut bytes = [0; 24];
        OsRng.fill_bytes(&mut bytes);
        let token = format!("si_{}", URL_SAFE_NO_PAD.encode(bytes));
        let (mut edit, _) = self.edit(user_id, server_id, Permission::Invite).await?;
        let token = edit.invite(&token).await?;
        edit.commit().await?;
        Ok(token)
    }

    pub async fn revoke_invite(&self, user_id: i64, server_id: i64) -> Result<(), ApiError> {
        let (mut edit, _) = self
            .edit(user_id, server_id, Permission::ManageServer)
            .await?;
        edit.revoke_invite().await?;
        Ok(edit.commit().await?)
    }

    pub async fn join(&self, user_id: i64, token: &str) -> Result<Server, ApiError> {
        match self.repo.join(user_id, token).await? {
            JoinOutcome::Joined(server) => {
                self.notify_updated(server.id).await;
                Ok(server)
            }
            JoinOutcome::Banned => Err(ApiError::conflict(
                "server_banned",
                "You are banned from this server",
            )),
            JoinOutcome::NotFound => Err(ApiError::bad_request(
                "invalid_invite",
                "This invite link is invalid or revoked",
            )),
        }
    }
}

pub(super) fn require(standing: &Standing, needed: Permission) -> Result<(), ApiError> {
    if standing.permissions.has(needed) {
        return Ok(());
    }
    Err(ApiError::forbidden(
        "missing_permission",
        "You don't have permission to do that",
    ))
}

pub(super) fn require_above(standing: &Standing, target: &Standing) -> Result<(), ApiError> {
    if standing.outranks(target.rank) {
        return Ok(());
    }
    Err(ApiError::forbidden(
        "member_above_you",
        "You can only manage members ranked below you",
    ))
}

pub(super) fn member_not_found() -> ApiError {
    ApiError::missing("member_not_found", "That person isn't in this server")
}

pub(super) fn channel_not_found() -> ApiError {
    ApiError::missing("channel_not_found", "This channel isn't available")
}

async fn set_access(
    edit: &mut ServerEdit,
    channel_id: i64,
    access: &ChannelAccess,
) -> Result<(), ApiError> {
    if edit.set_access(channel_id, access).await? {
        return Ok(());
    }
    Err(ApiError::bad_request(
        "invalid_role",
        "Pick roles from this server. Admins always have access",
    ))
}

fn require_cursor(after_id: i64) -> Result<(), ApiError> {
    if after_id < 0 {
        return Err(ApiError::bad_request("bad_cursor", "Invalid member cursor"));
    }
    Ok(())
}

fn server_name(name: &str) -> Result<&str, ApiError> {
    let name = name.trim();
    if !(1..=100).contains(&name.chars().count()) || name.contains('\0') {
        return Err(ApiError::bad_request(
            "invalid_server_name",
            "Server name must be 1 to 100 characters and cannot contain null characters",
        ));
    }
    Ok(name)
}

fn channel_name(name: &str) -> Result<&str, ApiError> {
    let name = name.trim();
    if !(1..=100).contains(&name.chars().count()) || name.contains('\0') {
        return Err(ApiError::bad_request(
            "invalid_channel_name",
            "Channel name must be 1 to 100 characters and contain no null characters",
        ));
    }
    Ok(name)
}

fn channel_error(error: RepoError) -> ApiError {
    match error {
        RepoError::Conflict => ApiError::conflict(
            "channel_name_taken",
            "A channel with that name already exists",
        ),
        other => other.into(),
    }
}
