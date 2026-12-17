use sqlx::PgPool;
use sqlx::postgres::PgPoolOptions;
use tracing::Instrument;

use crate::common::error::RepoError;

pub async fn connect(url: &str) -> anyhow::Result<PgPool> {
    let pool = PgPoolOptions::new()
        .max_connections(10)
        .connect(url)
        .await?;
    // WARN: rollbacks start an older api against newer migrations. Keep them backward compatible.
    sqlx::migrate!().set_ignore_missing(true).run(&pool).await?;
    Ok(pool)
}

pub async fn traced<T>(
    span: tracing::Span,
    query: impl Future<Output = Result<T, RepoError>>,
) -> Result<T, RepoError> {
    async { query.await.inspect_err(|e| tracing::error!(error = %e)) }
        .instrument(span)
        .await
}

pub fn repo<T>(result: Result<T, sqlx::Error>) -> Result<T, RepoError> {
    Ok(result?)
}

pub fn label_word(label: &'static str, n: usize) -> &'static str {
    label.split(' ').nth(n).unwrap_or_default()
}

#[macro_export]
macro_rules! sql {
    (@run $q:expr, $exec:expr, $fetch:ident) => {
        $crate::common::db::repo($q.$fetch($exec).await)
    };
    ($exec:expr, opt, $sql:expr $(, $arg:expr)* $(,)?) => {
        $crate::sql!(@run sqlx::query_as($sql)$(.bind($arg))*, $exec, fetch_optional)
    };
    ($exec:expr, one, $sql:expr $(, $arg:expr)* $(,)?) => {
        $crate::sql!(@run sqlx::query_as($sql)$(.bind($arg))*, $exec, fetch_one)
    };
    ($exec:expr, all, $sql:expr $(, $arg:expr)* $(,)?) => {
        $crate::sql!(@run sqlx::query_as($sql)$(.bind($arg))*, $exec, fetch_all)
    };
    ($exec:expr, scalar_opt, $sql:expr $(, $arg:expr)* $(,)?) => {
        $crate::sql!(@run sqlx::query_scalar($sql)$(.bind($arg))*, $exec, fetch_optional)
    };
    ($exec:expr, scalar, $sql:expr $(, $arg:expr)* $(,)?) => {
        $crate::sql!(@run sqlx::query_scalar($sql)$(.bind($arg))*, $exec, fetch_one)
    };
    ($exec:expr, scalar_all, $sql:expr $(, $arg:expr)* $(,)?) => {
        $crate::sql!(@run sqlx::query_scalar($sql)$(.bind($arg))*, $exec, fetch_all)
    };
    ($exec:expr, exec, $sql:expr $(, $arg:expr)* $(,)?) => {
        $crate::sql!(@run sqlx::query($sql)$(.bind($arg))*, $exec, execute)
    };
}

#[macro_export]
macro_rules! pg {
    ($exec:expr, $kind:ident, $label:literal, $sql:expr $(, $arg:expr)* $(,)?) => {
        $crate::common::db::traced(
            $crate::pg_span!($label),
            async { $crate::sql!($exec, $kind, $sql $(, $arg)*) },
        )
        .await
    };
}

#[macro_export]
macro_rules! pg_span {
    ($label:literal) => {
        tracing::info_span!(
            concat!("db ", $label),
            otel.kind = "client",
            db.system = "postgresql",
            db.operation = $crate::common::db::label_word($label, 0),
            db.collection.name = $crate::common::db::label_word($label, 1),
        )
    };
}
