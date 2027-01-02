use serde::{Deserialize, Serialize, Serializer};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Permission {
    ManageServer,
    ManageRoles,
    ManageChannels,
    Invite,
    Kick,
    Ban,
}

impl Permission {
    const ALL: [Self; 6] = [
        Self::ManageServer,
        Self::ManageRoles,
        Self::ManageChannels,
        Self::Invite,
        Self::Kick,
        Self::Ban,
    ];

    const fn bit(self) -> i32 {
        match self {
            Self::ManageServer => 1,
            Self::ManageRoles => 2,
            Self::ManageChannels => 4,
            Self::Invite => 8,
            Self::Kick => 16,
            Self::Ban => 32,
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize, sqlx::Type)]
#[serde(from = "Vec<Permission>")]
#[sqlx(transparent)]
pub struct Permissions(i32);

impl Permissions {
    pub const ALL: Self = Self(63);

    pub fn has(self, permission: Permission) -> bool {
        self.0 & permission.bit() != 0
    }

    pub fn covers(self, other: Self) -> bool {
        other.0 & !self.0 == 0
    }

    pub fn changed_from(self, other: Self) -> Self {
        Self(self.0 ^ other.0)
    }
}

impl From<Vec<Permission>> for Permissions {
    fn from(permissions: Vec<Permission>) -> Self {
        Self(permissions.into_iter().fold(0, |all, p| all | p.bit()))
    }
}

impl Serialize for Permissions {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.collect_seq(Permission::ALL.into_iter().filter(|p| self.has(*p)))
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Standing {
    pub is_owner: bool,
    pub permissions: Permissions,
    pub rank: i32,
}

impl Standing {
    pub const OWNER_RANK: i32 = i32::MAX;

    pub fn new(is_owner: bool, permissions: Permissions, rank: i32) -> Self {
        if is_owner {
            return Self {
                is_owner,
                permissions: Permissions::ALL,
                rank: Self::OWNER_RANK,
            };
        }
        Self {
            is_owner,
            permissions,
            rank,
        }
    }

    pub fn outranks(&self, rank: i32) -> bool {
        self.rank > rank
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{from_value, json, to_value};

    #[test]
    fn permissions_round_trip_as_names() {
        assert_eq!(
            Permissions::from(Permission::ALL.to_vec()),
            Permissions::ALL
        );
        let some: Permissions = from_value(json!(["ban", "invite", "ban"])).unwrap();
        assert_eq!(to_value(some).unwrap(), json!(["invite", "ban"]));
        assert!(from_value::<Permissions>(json!(["administrator"])).is_err());
    }

    #[test]
    fn covers_needs_every_permission() {
        let kick = Permissions::from(vec![Permission::Kick]);
        let both = Permissions::from(vec![Permission::Kick, Permission::Ban]);
        assert!(both.covers(kick));
        assert!(!kick.covers(both));
        assert!(kick.covers(Permissions::default()));
        assert_eq!(
            both.changed_from(kick),
            Permissions::from(vec![Permission::Ban])
        );
    }

    #[test]
    fn owner_outranks_admins_but_not_themselves() {
        let owner = Standing::new(true, Permissions::default(), 0);
        assert!(owner.outranks(1000));
        assert!(!owner.outranks(owner.rank));
        assert_eq!(owner.permissions, Permissions::ALL);
    }
}
