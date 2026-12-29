use super::{edit::ServerEdit, permissions::Permission, service::channel_not_found};
use crate::{
    app::AppState,
    common::{error::ApiError, middleware::auth::AuthUser},
    sql,
};
use axum::{
    Json, Router,
    extract::{Path, State},
    http::StatusCode,
    routing::get,
};
use serde::{Deserialize, Serialize};

#[derive(Serialize, sqlx::FromRow)]
struct Category {
    id: String,
    name: String,
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
enum Change {
    Create {
        name: String,
    },
    Rename {
        id: String,
        name: String,
    },
    Delete {
        id: String,
    },
    MoveCategory {
        id: String,
        before: Option<String>,
    },
    MoveChannel {
        id: String,
        category: Option<String>,
        before: Option<String>,
    },
}

pub(super) fn routes() -> Router<AppState> {
    Router::new().route("/servers/{server_id}/categories", get(list).patch(change))
}

async fn list(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(server): Path<i64>,
) -> Result<Json<Vec<Category>>, ApiError> {
    state.servers.standing(auth.user_id, server).await?;
    let query = "SELECT id::text AS id, name FROM server_categories WHERE server_id = $1 ORDER BY position, server_categories.id";
    Ok(Json(sql!(&state.servers.repo.pool, all, query, server)?))
}

fn missing() -> ApiError {
    ApiError::conflict(
        "layout_changed",
        "The channel list changed. Refresh and try again.",
    )
}

fn parse(id: String) -> Result<i64, ApiError> {
    id.parse()
        .map_err(|_| ApiError::bad_request("bad_id", "Invalid channel or category ID"))
}

fn name(raw: &str) -> Result<&str, ApiError> {
    let name = raw.trim();
    if !(1..=50).contains(&name.chars().count()) || name.chars().any(char::is_control) {
        return Err(ApiError::bad_request(
            "invalid_category",
            "Use 1 to 50 characters for the category name",
        ));
    }
    Ok(name)
}

fn insert_before(ids: &mut Vec<i64>, id: i64, before: Option<i64>) -> Result<(), ApiError> {
    ids.retain(|other| *other != id);
    let at = match before {
        Some(next) => ids
            .iter()
            .position(|other| *other == next)
            .ok_or_else(missing)?,
        None => ids.len(),
    };
    ids.insert(at, id);
    Ok(())
}

pub(super) async fn assign_new(
    edit: &mut ServerEdit,
    channel: i64,
    category: i64,
) -> Result<(), ApiError> {
    let query = "UPDATE server_channels c SET category_id=$3 FROM server_categories g
        WHERE c.server_id=$1 AND c.id=$2 AND g.server_id=$1 AND g.id=$3";
    if sql!(
        &mut *edit.tx,
        exec,
        query,
        edit.server_id,
        channel,
        category
    )?
    .rows_affected()
        == 0
    {
        return Err(missing());
    }
    Ok(())
}

async fn move_channel(
    edit: &mut ServerEdit,
    user: i64,
    id: i64,
    category: Option<i64>,
    before: Option<i64>,
) -> Result<(), ApiError> {
    edit.channel(user, id)
        .await?
        .ok_or_else(channel_not_found)?;
    if let Some(next) = before {
        edit.channel(user, next)
            .await?
            .ok_or_else(channel_not_found)?;
    }
    let query = "SELECT id FROM server_channels WHERE server_id=$1 AND category_id IS NOT DISTINCT FROM $2 ORDER BY position,id";
    let mut ids: Vec<i64> = sql!(&mut *edit.tx, scalar_all, query, edit.server_id, category)?;
    insert_before(&mut ids, id, before)?;
    let query = "UPDATE server_channels c SET category_id=$2, position=o.place::integer
        FROM unnest($3::bigint[]) WITH ORDINALITY AS o(id,place)
        WHERE c.server_id=$1 AND c.id=o.id";
    sql!(&mut *edit.tx, exec, query, edit.server_id, category, ids)?;
    Ok(())
}

async fn change(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(server): Path<i64>,
    Json(change): Json<Change>,
) -> Result<StatusCode, ApiError> {
    state
        .limiter
        .per_minute("server_layout:user", auth.user_id, 60)?;
    let (mut edit, _) = state
        .servers
        .edit(auth.user_id, server, Permission::ManageChannels)
        .await?;
    let query = "SELECT id FROM server_categories WHERE server_id=$1 ORDER BY position,id";
    let mut categories: Vec<i64> = sql!(&mut *edit.tx, scalar_all, query, server)?;
    let category_id = |raw| {
        let id = parse(raw)?;
        categories.contains(&id).then_some(id).ok_or_else(missing)
    };
    match change {
        Change::Create { name: raw } => {
            if categories.len() >= 50 {
                return Err(ApiError::conflict(
                    "category_limit",
                    "A server can have up to 50 categories",
                ));
            }
            let query = "INSERT INTO server_categories(server_id,id,name) VALUES ($1,$2,$3)";
            sql!(
                &mut *edit.tx,
                exec,
                query,
                server,
                state.servers.ids.next_id() as i64,
                name(&raw)?
            )?;
        }
        Change::Rename { id, name: raw } => {
            let query = "UPDATE server_categories SET name=$3 WHERE server_id=$1 AND id=$2";
            sql!(
                &mut *edit.tx,
                exec,
                query,
                server,
                category_id(id)?,
                name(&raw)?
            )?;
        }
        Change::Delete { id } => {
            sql!(
                &mut *edit.tx,
                exec,
                "DELETE FROM server_categories WHERE server_id=$1 AND id=$2",
                server,
                category_id(id)?
            )?;
        }
        Change::MoveCategory { id, before } => {
            let id = category_id(id)?;
            insert_before(&mut categories, id, before.map(parse).transpose()?)?;
            let query = "UPDATE server_categories c SET position=o.place::integer
                FROM unnest($2::bigint[]) WITH ORDINALITY AS o(id,place)
                WHERE c.server_id=$1 AND c.id=o.id";
            sql!(&mut *edit.tx, exec, query, server, categories)?;
        }
        Change::MoveChannel {
            id,
            category,
            before,
        } => {
            move_channel(
                &mut edit,
                auth.user_id,
                parse(id)?,
                category.map(category_id).transpose()?,
                before.map(parse).transpose()?,
            )
            .await?;
        }
    }
    state.servers.finish(edit, server).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn move_within_and_across_categories() {
        let mut ids = vec![1, 2, 3];
        insert_before(&mut ids, 3, Some(1)).unwrap();
        insert_before(&mut ids, 4, Some(2)).unwrap();
        insert_before(&mut ids, 1, None).unwrap();
        assert_eq!(ids, [3, 4, 2, 1]);
        assert!(insert_before(&mut ids, 5, Some(9)).is_err());
    }
}
