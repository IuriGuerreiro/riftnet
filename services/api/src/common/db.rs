use sqlx::PgPool;
use sqlx::postgres::PgPoolOptions;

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
        tracing::Instrument::instrument(
            async {
                $crate::sql!($exec, $kind, $sql $(, $arg)*)
                    .inspect_err(|e| tracing::error!(error = %e))
            },
            $crate::pg_span!($label),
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

#[cfg(test)]
pub(crate) mod tests {
    use sqlx::PgPool;

    pub async fn with_database(check: impl AsyncFn(PgPool, &str) -> anyhow::Result<()>) {
        with_migrator(sqlx::migrate!("./migrations"), check).await;
    }

    pub async fn with_database_through(
        version: i64,
        check: impl AsyncFn(PgPool, &str) -> anyhow::Result<()>,
    ) {
        let mut migrator = sqlx::migrate!("./migrations");
        migrator
            .migrations
            .to_mut()
            .retain(|m| m.version <= version);
        with_migrator(migrator, check).await;
    }

    async fn with_migrator(
        migrator: sqlx::migrate::Migrator,
        check: impl AsyncFn(PgPool, &str) -> anyhow::Result<()>,
    ) {
        let admin_url = std::env::var("IT_DATABASE_URL")
            .unwrap_or_else(|_| "postgres://app:app@127.0.0.1:55432/app".into());
        let admin = PgPool::connect(&admin_url).await.unwrap();
        let database = format!("api_test_{}", rand::random::<u32>());
        sqlx::query(&format!("CREATE DATABASE {database}"))
            .execute(&admin)
            .await
            .unwrap();
        let base = admin_url.rsplit_once('/').unwrap().0;
        let pool = PgPool::connect(&format!("{base}/{database}"))
            .await
            .unwrap();
        let result: anyhow::Result<()> = async {
            migrator.run(&pool).await?;
            check(pool.clone(), &database).await
        }
        .await;
        pool.close().await;
        sqlx::query(&format!("DROP DATABASE {database} WITH (FORCE)"))
            .execute(&admin)
            .await
            .unwrap();
        admin.close().await;
        result.unwrap();
    }
}
