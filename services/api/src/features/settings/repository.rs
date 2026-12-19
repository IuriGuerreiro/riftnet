use sqlx::PgPool;

use super::{NotificationPreferences, UpdateNotificationPreferences};
use crate::common::error::RepoError;
use crate::sql;

pub(super) struct PgSettingsRepository {
    pool: PgPool,
}

impl PgSettingsRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

impl PgSettingsRepository {
    pub async fn get(&self, user_id: i64) -> Result<NotificationPreferences, RepoError> {
        let sql = "SELECT COALESCE(p.messages, TRUE) AS messages, \
             COALESCE(p.incoming_calls, TRUE) AS incoming_calls, \
             COALESCE(p.friend_requests, TRUE) AS friend_requests, \
             COALESCE(p.friend_activity, TRUE) AS friend_activity \
             FROM users u LEFT JOIN notification_preferences p ON p.user_id = u.id \
             WHERE u.id = $1";
        sql!(&self.pool, one, sql, user_id)
    }

    pub async fn update(
        &self,
        user_id: i64,
        changes: UpdateNotificationPreferences,
    ) -> Result<NotificationPreferences, RepoError> {
        let sql = "INSERT INTO notification_preferences (user_id, messages, incoming_calls, friend_requests, friend_activity) \
             VALUES ($1, COALESCE($2, TRUE), COALESCE($3, TRUE), COALESCE($4, TRUE), COALESCE($5, TRUE)) \
             ON CONFLICT (user_id) DO UPDATE SET \
             messages = COALESCE($2, notification_preferences.messages), \
             incoming_calls = COALESCE($3, notification_preferences.incoming_calls), \
             friend_requests = COALESCE($4, notification_preferences.friend_requests), \
             friend_activity = COALESCE($5, notification_preferences.friend_activity) \
             RETURNING messages, incoming_calls, friend_requests, friend_activity";
        sql!(
            &self.pool,
            one,
            sql,
            user_id,
            changes.messages,
            changes.incoming_calls,
            changes.friend_requests,
            changes.friend_activity
        )
    }
}

impl PgSettingsRepository {
    pub async fn conversation(
        &self,
        user_id: i64,
        id: i64,
    ) -> Result<super::ConversationNotifications, RepoError> {
        let sql = "SELECT EXISTS(SELECT 1 FROM conversation_notification_preferences WHERE user_id = $1 AND conversation_id = $2)";
        let muted = sql!(&self.pool, scalar, sql, user_id, id)?;
        Ok(super::ConversationNotifications { muted })
    }

    pub async fn set_conversation(
        &self,
        user_id: i64,
        id: i64,
        muted: bool,
    ) -> Result<(), RepoError> {
        if muted {
            let sql = "INSERT INTO conversation_notification_preferences (user_id, conversation_id) VALUES ($1, $2) ON CONFLICT DO NOTHING";
            sql!(&self.pool, exec, sql, user_id, id)?;
        } else {
            let sql = "DELETE FROM conversation_notification_preferences WHERE user_id = $1 AND conversation_id = $2";
            sql!(&self.pool, exec, sql, user_id, id)?;
        }
        Ok(())
    }
}
