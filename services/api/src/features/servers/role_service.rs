use super::edit::ServerEdit;
use super::models::{Role, RoleKind};
use super::permissions::{Permission, Permissions, Standing};
use super::service::{ServerService, member_not_found, require_above};
use crate::common::error::ApiError;

const MAX_CUSTOM_ROLES: usize = 50;

#[derive(serde::Deserialize)]
pub struct NewRole {
    pub name: String,
    #[serde(default)]
    pub color: i32,
    #[serde(default)]
    pub permissions: Permissions,
}

#[derive(Default, serde::Deserialize)]
pub struct RoleChanges {
    pub name: Option<String>,
    pub color: Option<i32>,
    pub permissions: Option<Permissions>,
}

impl ServerService {
    pub async fn list_roles(&self, user_id: i64, server_id: i64) -> Result<Vec<Role>, ApiError> {
        self.standing(user_id, server_id).await?;
        Ok(self.repo.roles(server_id).await?)
    }

    pub async fn create_role(
        &self,
        user_id: i64,
        server_id: i64,
        new: NewRole,
    ) -> Result<Role, ApiError> {
        let name = role_name(&new.name)?;
        check_color(new.color)?;
        let (mut edit, standing) = self.edit_roles(user_id, server_id).await?;
        require_role_below(&standing, 0)?;
        require_covered(&standing, new.permissions)?;
        let roles = edit.roles().await?;
        if roles.iter().filter(|r| r.kind == RoleKind::Custom).count() >= MAX_CUSTOM_ROLES {
            return Err(ApiError::conflict(
                "role_limit",
                "A server can have up to 50 custom roles",
            ));
        }
        let id = self.ids.next_id() as i64;
        let role = edit.add_role(id, name, new.color, new.permissions).await?;
        self.finish(edit, server_id).await?;
        Ok(role)
    }

    pub async fn update_role(
        &self,
        user_id: i64,
        server_id: i64,
        role_id: i64,
        changes: RoleChanges,
    ) -> Result<Role, ApiError> {
        let (mut edit, standing) = self.edit_roles(user_id, server_id).await?;
        let mut role = edit.role(role_id).await?.ok_or_else(role_not_found)?;
        let restyled = changes.name.is_some() || changes.color.is_some();
        if role.kind == RoleKind::Admin || (role.kind == RoleKind::Everyone && restyled) {
            return Err(built_in_role());
        }
        require_role_below(&standing, role.position)?;
        if let Some(name) = changes.name {
            role.name = role_name(&name)?.into();
        }
        if let Some(color) = changes.color {
            check_color(color)?;
            role.color = color;
        }
        if let Some(permissions) = changes.permissions {
            require_covered(&standing, permissions.changed_from(role.permissions))?;
            role.permissions = permissions;
        }
        edit.save_role(&role).await?;
        self.finish(edit, server_id).await?;
        Ok(role)
    }

    pub async fn delete_role(
        &self,
        user_id: i64,
        server_id: i64,
        role_id: i64,
    ) -> Result<(), ApiError> {
        let (mut edit, standing) = self.edit_roles(user_id, server_id).await?;
        let role = edit.role(role_id).await?.ok_or_else(role_not_found)?;
        if role.kind != RoleKind::Custom {
            return Err(built_in_role());
        }
        require_role_below(&standing, role.position)?;
        require_covered(&standing, role.permissions)?;
        edit.delete_role(&role).await?;
        self.finish(edit, server_id).await
    }

    pub async fn order_roles(
        &self,
        user_id: i64,
        server_id: i64,
        highest_first: Vec<i64>,
    ) -> Result<Vec<Role>, ApiError> {
        let (mut edit, standing) = self.edit_roles(user_id, server_id).await?;
        let roles = edit.roles().await?;
        let custom: Vec<&Role> = roles
            .iter()
            .filter(|r| r.kind == RoleKind::Custom)
            .collect();
        let mut current: Vec<i64> = custom.iter().map(|r| r.id).collect();
        let locked = custom
            .iter()
            .filter(|r| !standing.outranks(r.position))
            .count();
        let untouched = highest_first.get(..locked) == Some(&current[..locked]);
        let mut wanted = highest_first.clone();
        current.sort_unstable();
        wanted.sort_unstable();
        if current != wanted {
            return Err(ApiError::conflict(
                "roles_changed",
                "The roles changed. Refresh and try again",
            ));
        }
        if !untouched {
            return Err(role_above_you());
        }
        edit.order_roles(&highest_first).await?;
        let roles = edit.roles().await?;
        self.finish(edit, server_id).await?;
        Ok(roles)
    }

    pub async fn assign_role(
        &self,
        actor_id: i64,
        server_id: i64,
        user_id: i64,
        role_id: i64,
    ) -> Result<(), ApiError> {
        let mut edit = self
            .member_role(actor_id, server_id, user_id, role_id)
            .await?;
        edit.assign_role(user_id, role_id).await?;
        self.finish(edit, server_id).await
    }

    pub async fn unassign_role(
        &self,
        actor_id: i64,
        server_id: i64,
        user_id: i64,
        role_id: i64,
    ) -> Result<(), ApiError> {
        let mut edit = self
            .member_role(actor_id, server_id, user_id, role_id)
            .await?;
        edit.unassign_role(user_id, role_id).await?;
        self.finish(edit, server_id).await
    }

    async fn member_role(
        &self,
        actor_id: i64,
        server_id: i64,
        user_id: i64,
        role_id: i64,
    ) -> Result<ServerEdit, ApiError> {
        let (mut edit, standing) = self.edit_roles(actor_id, server_id).await?;
        let role = edit.role(role_id).await?.ok_or_else(role_not_found)?;
        if role.kind == RoleKind::Everyone {
            return Err(built_in_role());
        }
        require_role_below(&standing, role.position)?;
        require_covered(&standing, role.permissions)?;
        let target = edit.standing(user_id).await?.ok_or_else(member_not_found)?;
        if !(standing.is_owner && actor_id == user_id) {
            require_above(&standing, &target)?;
        }
        Ok(edit)
    }

    async fn edit_roles(
        &self,
        user_id: i64,
        server_id: i64,
    ) -> Result<(ServerEdit, Standing), ApiError> {
        self.edit(user_id, server_id, Permission::ManageRoles).await
    }
}

fn require_role_below(standing: &Standing, position: i32) -> Result<(), ApiError> {
    if standing.outranks(position) {
        return Ok(());
    }
    Err(role_above_you())
}

fn require_covered(standing: &Standing, permissions: Permissions) -> Result<(), ApiError> {
    if standing.permissions.covers(permissions) {
        return Ok(());
    }
    Err(ApiError::forbidden(
        "permission_not_yours",
        "You can only grant or remove permissions you have yourself",
    ))
}

fn role_name(name: &str) -> Result<&str, ApiError> {
    let name = name.trim();
    if !(1..=50).contains(&name.chars().count()) || name.contains('\0') {
        return Err(ApiError::bad_request(
            "invalid_role_name",
            "Role name must be 1 to 50 characters and contain no null characters",
        ));
    }
    Ok(name)
}

fn check_color(color: i32) -> Result<(), ApiError> {
    if (0..=0x00ff_ffff).contains(&color) {
        return Ok(());
    }
    Err(ApiError::bad_request(
        "invalid_color",
        "Role color must be an RGB value",
    ))
}

fn role_above_you() -> ApiError {
    ApiError::forbidden(
        "role_above_you",
        "You can only manage roles ranked below yours",
    )
}

fn role_not_found() -> ApiError {
    ApiError::missing("role_not_found", "That role no longer exists")
}

fn built_in_role() -> ApiError {
    ApiError::conflict("built_in_role", "Built-in roles can't be changed this way")
}
