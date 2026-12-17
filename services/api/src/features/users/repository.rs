use async_trait::async_trait;
use sqlx::PgPool;

use super::image::ProfileImage;
use super::models::User;
use crate::common::error::RepoError;

#[derive(Debug, Default, Clone, Copy)]
pub struct ProfileUpdate<'a> {
    pub display_name: Option<Option<&'a str>>,
    pub bio: Option<Option<&'a str>>,
    pub custom_status: Option<Option<&'a str>>,
    pub pronouns: Option<Option<&'a str>>,
    pub accent_color: Option<Option<i32>>,
}

#[async_trait]
pub trait UserRepo: Send + Sync {
    async fn find_by_id(&self, id: i64) -> Result<Option<User>, RepoError>;
    async fn find_by_ids(&self, ids: &[i64]) -> Result<Vec<User>, RepoError>;
    // INVARIANT: `username` must already be lowercase.
    async fn find_by_username(&self, username: &str) -> Result<Option<User>, RepoError>;
    async fn search_by_username_prefix(
        &self,
        prefix: &str,
        upper_bound: &str,
        exclude_id: i64,
        limit: i64,
    ) -> Result<Vec<User>, RepoError>;
    async fn set_username(&self, id: i64, username: &str) -> Result<Option<User>, RepoError>;
    async fn set_profile(
        &self,
        id: i64,
        update: ProfileUpdate<'_>,
    ) -> Result<Option<User>, RepoError>;
    async fn set_image(
        &self,
        id: i64,
        kind: ProfileImage,
        hash: Option<&[u8]>,
    ) -> Result<Option<(User, Option<Vec<u8>>)>, RepoError>;
}

pub struct PgUserRepo {
    pool: PgPool,
}

impl PgUserRepo {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

#[async_trait]
impl UserRepo for PgUserRepo {
    #[tracing::instrument(name = "db SELECT users", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "SELECT", db.collection.name = "users"))]
    async fn find_by_id(&self, id: i64) -> Result<Option<User>, RepoError> {
        Ok(sqlx::query_as("SELECT * FROM users WHERE id = $1")
            .bind(id)
            .fetch_optional(&self.pool)
            .await?)
    }

    #[tracing::instrument(name = "db SELECT users", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "SELECT", db.collection.name = "users"))]
    async fn find_by_username(&self, username: &str) -> Result<Option<User>, RepoError> {
        Ok(sqlx::query_as("SELECT * FROM users WHERE username = $1")
            .bind(username)
            .fetch_optional(&self.pool)
            .await?)
    }

    #[tracing::instrument(name = "db SELECT users", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "SELECT", db.collection.name = "users"))]
    async fn find_by_ids(&self, ids: &[i64]) -> Result<Vec<User>, RepoError> {
        Ok(sqlx::query_as("SELECT * FROM users WHERE id = ANY($1)")
            .bind(ids)
            .fetch_all(&self.pool)
            .await?)
    }

    #[tracing::instrument(name = "db SELECT users", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "SELECT", db.collection.name = "users"))]
    async fn search_by_username_prefix(
        &self,
        prefix: &str,
        upper_bound: &str,
        exclude_id: i64,
        limit: i64,
    ) -> Result<Vec<User>, RepoError> {
        Ok(sqlx::query_as(
            "SELECT * FROM users \
             WHERE username ~>=~ $1 AND username ~<~ $2 AND id <> $3 \
             ORDER BY username USING ~<~ \
             LIMIT $4",
        )
        .bind(prefix)
        .bind(upper_bound)
        .bind(exclude_id)
        .bind(limit)
        .fetch_all(&self.pool)
        .await?)
    }

    #[tracing::instrument(name = "db UPDATE users", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "UPDATE", db.collection.name = "users"))]
    async fn set_username(&self, id: i64, username: &str) -> Result<Option<User>, RepoError> {
        Ok(
            sqlx::query_as("UPDATE users SET username = $2 WHERE id = $1 RETURNING *")
                .bind(id)
                .bind(username)
                .fetch_optional(&self.pool)
                .await?,
        )
    }

    #[tracing::instrument(name = "db UPDATE users", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "UPDATE", db.collection.name = "users"))]
    async fn set_profile(&self, id: i64, u: ProfileUpdate<'_>) -> Result<Option<User>, RepoError> {
        Ok(sqlx::query_as(
            "UPDATE users SET \
               display_name = CASE WHEN $2 THEN $3 ELSE display_name END, \
               bio = CASE WHEN $4 THEN $5 ELSE bio END, \
               custom_status = CASE WHEN $6 THEN $7 ELSE custom_status END, \
               pronouns = CASE WHEN $8 THEN $9 ELSE pronouns END, \
               accent_color = CASE WHEN $10 THEN $11 ELSE accent_color END \
             WHERE id = $1 RETURNING *",
        )
        .bind(id)
        .bind(u.display_name.is_some())
        .bind(u.display_name.flatten())
        .bind(u.bio.is_some())
        .bind(u.bio.flatten())
        .bind(u.custom_status.is_some())
        .bind(u.custom_status.flatten())
        .bind(u.pronouns.is_some())
        .bind(u.pronouns.flatten())
        .bind(u.accent_color.is_some())
        .bind(u.accent_color.flatten())
        .fetch_optional(&self.pool)
        .await?)
    }

    #[tracing::instrument(name = "db UPDATE users", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "UPDATE", db.collection.name = "users"))]
    async fn set_image(
        &self,
        id: i64,
        kind: ProfileImage,
        hash: Option<&[u8]>,
    ) -> Result<Option<(User, Option<Vec<u8>>)>, RepoError> {
        // INVARIANT: fixed strings only; the column name is never user input.
        let (select, update) = match kind {
            ProfileImage::Avatar => (
                "SELECT avatar_hash FROM users WHERE id = $1 FOR UPDATE",
                "UPDATE users SET avatar_hash = $2 WHERE id = $1 RETURNING *",
            ),
            ProfileImage::Banner => (
                "SELECT banner_hash FROM users WHERE id = $1 FOR UPDATE",
                "UPDATE users SET banner_hash = $2 WHERE id = $1 RETURNING *",
            ),
        };
        let mut tx = self.pool.begin().await?;
        let old: Option<(Option<Vec<u8>>,)> = sqlx::query_as(select)
            .bind(id)
            .fetch_optional(&mut *tx)
            .await?;
        let Some((old,)) = old else {
            return Ok(None);
        };
        let user: User = sqlx::query_as(update)
            .bind(id)
            .bind(hash)
            .fetch_one(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(Some((user, old)))
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use std::collections::HashMap;
    use std::sync::Mutex;

    use super::*;

    pub struct FakeUsers(Mutex<HashMap<i64, User>>);

    impl FakeUsers {
        pub fn new(accounts: &[(i64, &str)]) -> Self {
            let mut users = HashMap::new();
            for &(id, name) in accounts {
                users.insert(
                    id,
                    User {
                        id,
                        username: Some(name.into()),
                        display_name: None,
                        bio: None,
                        custom_status: None,
                        avatar_hash: None,
                        banner_hash: None,
                        accent_color: None,
                        pronouns: None,
                        created_at: chrono::Utc::now(),
                    },
                );
            }
            Self(Mutex::new(users))
        }
    }

    #[async_trait]
    impl UserRepo for FakeUsers {
        async fn find_by_id(&self, id: i64) -> Result<Option<User>, RepoError> {
            Ok(self.0.lock().unwrap().get(&id).cloned())
        }
        async fn find_by_ids(&self, ids: &[i64]) -> Result<Vec<User>, RepoError> {
            let users = self.0.lock().unwrap();
            Ok(ids.iter().filter_map(|id| users.get(id).cloned()).collect())
        }
        async fn find_by_username(&self, name: &str) -> Result<Option<User>, RepoError> {
            Ok(self
                .0
                .lock()
                .unwrap()
                .values()
                .find(|u| u.username.as_deref() == Some(name))
                .cloned())
        }
        async fn search_by_username_prefix(
            &self,
            _: &str,
            _: &str,
            _: i64,
            _: i64,
        ) -> Result<Vec<User>, RepoError> {
            unimplemented!()
        }
        async fn set_username(&self, id: i64, name: &str) -> Result<Option<User>, RepoError> {
            let mut users = self.0.lock().unwrap();
            Ok(users.get_mut(&id).map(|u| {
                u.username = Some(name.into());
                u.clone()
            }))
        }
        async fn set_profile(
            &self,
            id: i64,
            up: ProfileUpdate<'_>,
        ) -> Result<Option<User>, RepoError> {
            let mut users = self.0.lock().unwrap();
            Ok(users.get_mut(&id).map(|u| {
                if let Some(v) = up.display_name {
                    u.display_name = v.map(String::from);
                }
                if let Some(v) = up.bio {
                    u.bio = v.map(String::from);
                }
                if let Some(v) = up.custom_status {
                    u.custom_status = v.map(String::from);
                }
                if let Some(v) = up.pronouns {
                    u.pronouns = v.map(String::from);
                }
                if let Some(v) = up.accent_color {
                    u.accent_color = v;
                }
                u.clone()
            }))
        }
        async fn set_image(
            &self,
            id: i64,
            kind: ProfileImage,
            hash: Option<&[u8]>,
        ) -> Result<Option<(User, Option<Vec<u8>>)>, RepoError> {
            let mut users = self.0.lock().unwrap();
            Ok(users.get_mut(&id).map(|u| {
                let field = match kind {
                    ProfileImage::Avatar => &mut u.avatar_hash,
                    ProfileImage::Banner => &mut u.banner_hash,
                };
                let old = std::mem::replace(field, hash.map(<[u8]>::to_vec));
                (u.clone(), old)
            }))
        }
    }
}
