use super::{repository::PgServerRepo, service::channel_not_found};
use crate::{
    app::AppState,
    common::{error::ApiError, middleware::auth::AuthUser},
    sql,
};
use axum::{
    Json, Router,
    extract::{Path, State},
    http::StatusCode,
    routing::{get, put},
};
use serde::Serialize;

pub(super) fn routes() -> Router<AppState> {
    Router::new().route("/servers/unread", get(list)).route(
        "/servers/{server_id}/channels/{channel_id}/read/{through}",
        put(read),
    )
}

fn mentions(text: &str) -> Vec<String> {
    let mut names = Vec::new();
    for (i, _) in text.match_indices('@') {
        if text[..i].ends_with(|c: char| c.is_alphanumeric() || matches!(c, '_' | '@' | '.')) {
            continue;
        }
        let rest = &text[i + 1..];
        let name = rest
            .split(|c: char| !c.is_ascii_alphanumeric() && !matches!(c, '_' | '.'))
            .next()
            .unwrap_or("")
            .trim_end_matches('.');
        if (1..=32).contains(&name.len()) {
            names.push(name.to_ascii_lowercase());
        }
    }
    names
}

impl PgServerRepo {
    pub(super) async fn record_activity(&self, channel: i64, id: i64, author: i64, text: &str) {
        let query="INSERT INTO channel_activity(channel_id,message_id,author_id,mentions)
 SELECT $1,$2,$3,ARRAY(SELECT DISTINCT u.id FROM users u JOIN server_channel_grants g ON g.user_id=u.id
 WHERE g.channel_id=$1 AND u.username=ANY($4::text[]))
 ON CONFLICT(channel_id,message_id) DO UPDATE SET mentions=excluded.mentions";
        if let Err(error) = sql!(&self.pool, exec, query, channel, id, author, mentions(text)) {
            tracing::warn!(%error,"channel activity update failed");
        }
    }
    pub(super) async fn forget_activity(&self, channel: i64, id: i64) {
        if let Err(error) = sql!(
            &self.pool,
            exec,
            "DELETE FROM channel_activity WHERE channel_id=$1 AND message_id=$2",
            channel,
            id
        ) {
            tracing::warn!(%error,"channel activity removal failed");
        }
    }
}

#[derive(sqlx::FromRow, Serialize)]
struct Unread {
    server_id: String,
    channel_id: String,
    latest: String,
    mentions: i64,
}

async fn list(
    auth: AuthUser,
    State(state): State<AppState>,
) -> Result<Json<Vec<Unread>>, ApiError> {
    let query = "SELECT g.server_id::text AS server_id, g.channel_id::text AS channel_id,
 max(a.message_id)::text AS latest, count(*) FILTER(WHERE $1=ANY(a.mentions)) AS mentions
 FROM (SELECT DISTINCT server_id,channel_id FROM server_channel_grants WHERE user_id=$1) g
 LEFT JOIN channel_reads r ON r.channel_id=g.channel_id AND r.user_id=$1
 JOIN channel_activity a ON a.channel_id=g.channel_id AND a.message_id>COALESCE(r.through_id,0)
 WHERE a.author_id<>$1 GROUP BY g.server_id,g.channel_id";
    Ok(Json(sql!(
        &state.servers.repo.pool,
        all,
        query,
        auth.user_id
    )?))
}

async fn read(
    auth: AuthUser,
    State(state): State<AppState>,
    Path((server, channel, through)): Path<(i64, i64, i64)>,
) -> Result<StatusCode, ApiError> {
    let query="INSERT INTO channel_reads(server_id,channel_id,user_id,through_id)
 SELECT DISTINCT server_id,channel_id,user_id,$4 FROM server_channel_grants
 WHERE server_id=$1 AND channel_id=$2 AND user_id=$3
 ON CONFLICT(user_id,channel_id) DO UPDATE SET through_id=greatest(channel_reads.through_id,excluded.through_id)";
    let result = sql!(
        &state.servers.repo.pool,
        exec,
        query,
        server,
        channel,
        auth.user_id,
        through
    )?;
    if result.rows_affected() == 0 {
        return Err(channel_not_found());
    }
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn handles_and_email() {
        assert_eq!(
            mentions("Hi @Maya, @leo.gg. mail@example.com"),
            ["maya", "leo.gg"]
        );
    }
}
