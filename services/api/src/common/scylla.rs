use anyhow::Context;
use std::sync::Arc;

use scylla::client::session::Session;
use scylla::client::session_builder::SessionBuilder;
use scylla::response::query_result::QueryRowsResult;
use scylla::serialize::row::SerializeRow;
use scylla::statement::Consistency;
use scylla::statement::prepared::PreparedStatement;
use scylla::value::Row;

const SCHEMA: &[&str] = &[
    include_str!("../../scylla/001_conversations.cql"),
    include_str!("../../scylla/002_messages.cql"),
    include_str!("../../scylla/003_group_dms.cql"),
    include_str!("../../scylla/004_message_edits.cql"),
    include_str!("../../scylla/005_message_attachments.cql"),
    include_str!("../../scylla/006_message_reactions.cql"),
    include_str!("../../scylla/007_message_replies.cql"),
    include_str!("../../scylla/008_activity_unread.cql"),
];

pub async fn connect(
    nodes: &[String],
    keyspace: &str,
    replication: u8,
) -> anyhow::Result<Arc<Session>> {
    let session = SessionBuilder::new().known_nodes(nodes).build().await?;

    session
        .query_unpaged(
            format!(
                "CREATE KEYSPACE IF NOT EXISTS {keyspace} WITH replication = \
                 {{'class': 'NetworkTopologyStrategy', 'replication_factor': {replication}}} \
                 AND tablets = {{'enabled': false}}"
            ),
            (),
        )
        .await?;
    session.use_keyspace(keyspace, false).await?;

    for file in SCHEMA {
        for statement in statements(file) {
            if let Err(err) = session.query_unpaged(statement.as_str(), ()).await
                && !already_applied(&statement, &err.to_string())
            {
                return Err(err.into());
            }
        }
    }
    Ok(Arc::new(session))
}

pub async fn prepare(session: &Session, cql: &str) -> anyhow::Result<PreparedStatement> {
    session
        .prepare(cql)
        .await
        .with_context(|| format!("prepare: {cql}"))
}

pub async fn rows(
    session: &Session,
    statement: &PreparedStatement,
    values: impl SerializeRow,
) -> anyhow::Result<QueryRowsResult> {
    Ok(session
        .execute_unpaged(statement, values)
        .await?
        .into_rows_result()?)
}

pub async fn apply(
    session: &Session,
    statement: &PreparedStatement,
    values: impl SerializeRow,
) -> anyhow::Result<bool> {
    lwt_applied(&rows(session, statement, values).await?)
}

pub async fn serial_id(
    session: &Session,
    statement: &PreparedStatement,
    values: impl SerializeRow,
) -> anyhow::Result<i64> {
    let mut read = statement.clone();
    read.set_consistency(Consistency::Serial);
    let (id,) = rows(session, &read, values).await?.first_row::<(i64,)>()?;
    Ok(id)
}

pub fn lwt_applied(reply: &QueryRowsResult) -> anyhow::Result<bool> {
    let row = reply
        .rows::<Row>()?
        .next()
        .transpose()?
        .ok_or_else(|| anyhow::anyhow!("LWT reply has no row"))?;
    Ok(row
        .columns
        .first()
        .cloned()
        .flatten()
        .and_then(|v| v.as_boolean())
        == Some(true))
}

fn already_applied(statement: &str, error: &str) -> bool {
    statement
        .trim_start()
        .to_uppercase()
        .starts_with("ALTER TABLE")
        && error.contains("conflicts with an existing column")
}

fn statements(file: &str) -> Vec<String> {
    let without_comments: String = file
        .lines()
        .map(|l| l.split("--").next().unwrap_or(""))
        .collect::<Vec<_>>()
        .join("\n");
    without_comments
        .split(';')
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from)
        .collect()
}

#[cfg(test)]
mod tests {
    #[test]
    fn splits_statements_and_drops_comments() {
        let s = super::statements("-- hi\nCREATE A (x int); -- trailing\n\nCREATE B;\n");
        assert_eq!(s, vec!["CREATE A (x int)", "CREATE B"]);
    }
}
