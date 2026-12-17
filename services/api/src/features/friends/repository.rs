use async_trait::async_trait;
use sqlx::PgPool;

use super::models::{Friendship, ordered_pair};
use crate::common::error::RepoError;

#[async_trait]
pub trait FriendRepo: Send + Sync {
    async fn find(&self, a: i64, b: i64) -> Result<Option<Friendship>, RepoError>;
    async fn list_for_user(&self, user_id: i64) -> Result<Vec<Friendship>, RepoError>;
    async fn count_pending_outgoing(&self, user_id: i64) -> Result<i64, RepoError>;
    async fn create_request(&self, requester: i64, target: i64) -> Result<Friendship, RepoError>;
    async fn accept(&self, acceptor: i64, requester: i64) -> Result<Option<Friendship>, RepoError>;
    async fn delete(&self, a: i64, b: i64) -> Result<Option<Friendship>, RepoError>;
}

pub struct PgFriendRepo {
    pool: PgPool,
}

impl PgFriendRepo {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

#[async_trait]
impl FriendRepo for PgFriendRepo {
    #[tracing::instrument(name = "db SELECT friendships", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "SELECT", db.collection.name = "friendships"))]
    async fn find(&self, a: i64, b: i64) -> Result<Option<Friendship>, RepoError> {
        let (low, high) = ordered_pair(a, b);
        Ok(
            sqlx::query_as("SELECT * FROM friendships WHERE user_low = $1 AND user_high = $2")
                .bind(low)
                .bind(high)
                .fetch_optional(&self.pool)
                .await?,
        )
    }

    #[tracing::instrument(name = "db SELECT friendships", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "SELECT", db.collection.name = "friendships"))]
    async fn list_for_user(&self, user_id: i64) -> Result<Vec<Friendship>, RepoError> {
        Ok(sqlx::query_as(
            "SELECT * FROM friendships WHERE user_low = $1 \
             UNION ALL \
             SELECT * FROM friendships WHERE user_high = $1 \
             ORDER BY created_at DESC",
        )
        .bind(user_id)
        .fetch_all(&self.pool)
        .await?)
    }

    #[tracing::instrument(name = "db SELECT friendships", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "SELECT", db.collection.name = "friendships"))]
    async fn count_pending_outgoing(&self, user_id: i64) -> Result<i64, RepoError> {
        Ok(sqlx::query_scalar(
            "SELECT count(*) FROM friendships \
             WHERE (user_low = $1 OR user_high = $1) AND requester_id = $1 AND status = 'pending'",
        )
        .bind(user_id)
        .fetch_one(&self.pool)
        .await?)
    }

    #[tracing::instrument(name = "db INSERT friendships", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "INSERT", db.collection.name = "friendships"))]
    async fn create_request(&self, requester: i64, target: i64) -> Result<Friendship, RepoError> {
        let (low, high) = ordered_pair(requester, target);
        Ok(sqlx::query_as(
            "INSERT INTO friendships (user_low, user_high, requester_id) \
             VALUES ($1, $2, $3) RETURNING *",
        )
        .bind(low)
        .bind(high)
        .bind(requester)
        .fetch_one(&self.pool)
        .await?)
    }

    #[tracing::instrument(name = "db UPDATE friendships", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "UPDATE", db.collection.name = "friendships"))]
    async fn accept(&self, acceptor: i64, requester: i64) -> Result<Option<Friendship>, RepoError> {
        let (low, high) = ordered_pair(acceptor, requester);
        Ok(sqlx::query_as(
            "UPDATE friendships SET status = 'accepted', accepted_at = now() \
             WHERE user_low = $1 AND user_high = $2 AND status = 'pending' AND requester_id = $3 \
             RETURNING *",
        )
        .bind(low)
        .bind(high)
        .bind(requester)
        .fetch_optional(&self.pool)
        .await?)
    }

    #[tracing::instrument(name = "db DELETE friendships", skip_all, err(Display), fields(otel.kind = "client", db.system = "postgresql", db.operation = "DELETE", db.collection.name = "friendships"))]
    async fn delete(&self, a: i64, b: i64) -> Result<Option<Friendship>, RepoError> {
        let (low, high) = ordered_pair(a, b);
        Ok(sqlx::query_as(
            "DELETE FROM friendships WHERE user_low = $1 AND user_high = $2 RETURNING *",
        )
        .bind(low)
        .bind(high)
        .fetch_optional(&self.pool)
        .await?)
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use std::collections::HashMap;
    use std::sync::Mutex;

    use chrono::Utc;

    use super::*;
    use crate::features::friends::models::FriendshipStatus;

    #[derive(Default)]
    pub(crate) struct FakeFriendRepo {
        rows: Mutex<HashMap<(i64, i64), Friendship>>,
    }

    impl FakeFriendRepo {
        pub fn with(self, requester: i64, target: i64, status: FriendshipStatus) -> Self {
            let pair = ordered_pair(requester, target);
            self.rows
                .lock()
                .unwrap()
                .insert(pair, friendship(requester, target, status));
            self
        }
    }

    fn friendship(requester_id: i64, target: i64, status: FriendshipStatus) -> Friendship {
        let (user_low, user_high) = ordered_pair(requester_id, target);
        Friendship {
            user_low,
            user_high,
            requester_id,
            status,
            created_at: Utc::now(),
            accepted_at: None,
        }
    }

    #[async_trait]
    impl FriendRepo for FakeFriendRepo {
        async fn find(&self, a: i64, b: i64) -> Result<Option<Friendship>, RepoError> {
            Ok(self.rows.lock().unwrap().get(&ordered_pair(a, b)).cloned())
        }
        async fn list_for_user(&self, user_id: i64) -> Result<Vec<Friendship>, RepoError> {
            let rows = self.rows.lock().unwrap();
            Ok(rows
                .values()
                .filter(|r| r.user_low == user_id || r.user_high == user_id)
                .cloned()
                .collect())
        }
        async fn count_pending_outgoing(&self, user_id: i64) -> Result<i64, RepoError> {
            let rows = self.rows.lock().unwrap();
            Ok(rows
                .values()
                .filter(|r| r.requester_id == user_id && r.status == FriendshipStatus::Pending)
                .count() as i64)
        }
        async fn create_request(
            &self,
            requester: i64,
            target: i64,
        ) -> Result<Friendship, RepoError> {
            let (user_low, user_high) = ordered_pair(requester, target);
            let mut rows = self.rows.lock().unwrap();
            if rows.contains_key(&(user_low, user_high)) {
                return Err(RepoError::Conflict);
            }
            let row = friendship(requester, target, FriendshipStatus::Pending);
            rows.insert((user_low, user_high), row.clone());
            Ok(row)
        }
        async fn accept(
            &self,
            acceptor: i64,
            requester: i64,
        ) -> Result<Option<Friendship>, RepoError> {
            let mut rows = self.rows.lock().unwrap();
            let Some(row) = rows.get_mut(&ordered_pair(acceptor, requester)) else {
                return Ok(None);
            };
            if row.status != FriendshipStatus::Pending || row.requester_id != requester {
                return Ok(None);
            }
            row.status = FriendshipStatus::Accepted;
            row.accepted_at = Some(Utc::now());
            Ok(Some(row.clone()))
        }
        async fn delete(&self, a: i64, b: i64) -> Result<Option<Friendship>, RepoError> {
            Ok(self.rows.lock().unwrap().remove(&ordered_pair(a, b)))
        }
    }
}
