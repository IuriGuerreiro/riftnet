use axum::Json;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use serde_json::json;

#[derive(Debug, thiserror::Error)]
pub enum ApiError {
    #[error("{message}")]
    BadRequest { code: &'static str, message: String },
    #[error("unauthorized: {0}")]
    Unauthorized(&'static str),
    #[error("{message}")]
    Conflict { code: &'static str, message: String },
    #[error("{message}")]
    Forbidden { code: &'static str, message: String },
    #[error("not found")]
    NotFound,
    #[error("{message}")]
    Missing { code: &'static str, message: String },
    #[error("too many requests")]
    TooManyRequests,
    #[error("rate limited")]
    RateLimited { retry_after: std::time::Duration },
    #[error(transparent)]
    Internal(#[from] anyhow::Error),
}

impl ApiError {
    pub fn bad_request(code: &'static str, message: impl Into<String>) -> Self {
        Self::BadRequest {
            code,
            message: message.into(),
        }
    }

    pub fn conversation_not_found() -> Self {
        Self::bad_request("conversation_not_found", "conversation not found")
    }

    pub fn forbidden(code: &'static str, message: impl Into<String>) -> Self {
        Self::Forbidden {
            code,
            message: message.into(),
        }
    }

    pub fn missing(code: &'static str, message: impl Into<String>) -> Self {
        Self::Missing {
            code,
            message: message.into(),
        }
    }

    pub fn conflict(code: &'static str, message: impl Into<String>) -> Self {
        Self::Conflict {
            code,
            message: message.into(),
        }
    }
}

impl From<RepoError> for ApiError {
    fn from(err: RepoError) -> Self {
        match err {
            RepoError::Conflict => Self::conflict("conflict", "already exists"),
            RepoError::Other(e) => Self::Internal(e),
        }
    }
}

impl ApiError {
    pub fn describe(&self) -> (StatusCode, &'static str, String) {
        match self {
            Self::BadRequest { code, message } => (StatusCode::BAD_REQUEST, *code, message.clone()),
            Self::Unauthorized(code) => (StatusCode::UNAUTHORIZED, *code, "unauthorized".into()),
            Self::Conflict { code, message } => (StatusCode::CONFLICT, *code, message.clone()),
            Self::Forbidden { code, message } => (StatusCode::FORBIDDEN, *code, message.clone()),
            Self::Missing { code, message } => (StatusCode::NOT_FOUND, *code, message.clone()),
            Self::NotFound => (StatusCode::NOT_FOUND, "not_found", "not found".into()),
            Self::TooManyRequests => (
                StatusCode::TOO_MANY_REQUESTS,
                "rate_limited",
                "too many requests, slow down".into(),
            ),
            Self::RateLimited { retry_after } => (
                StatusCode::TOO_MANY_REQUESTS,
                "rate_limited",
                format!("too many requests, retry in {}ms", retry_after.as_millis()),
            ),
            Self::Internal(err) => {
                tracing::error!(error = ?err, "internal error");
                (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "internal",
                    "something went wrong".into(),
                )
            }
        }
    }
}

impl ApiError {
    pub fn retry_after(&self) -> Option<std::time::Duration> {
        match self {
            Self::RateLimited { retry_after } => Some(*retry_after),
            _ => None,
        }
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let (status, code, message) = self.describe();
        tracing::Span::current().record("error.code", code);
        let Some(wait) = self.retry_after() else {
            return (status, Json(json!({ "code": code, "message": message }))).into_response();
        };
        let ms = wait.as_millis() as u64;
        let secs = ms.div_ceil(1000).to_string();
        let body = json!({ "code": code, "message": message, "retry_after_ms": ms });
        (
            status,
            [(axum::http::header::RETRY_AFTER, secs)],
            Json(body),
        )
            .into_response()
    }
}

#[derive(Debug, thiserror::Error)]
pub enum RepoError {
    #[error("conflict")]
    Conflict,
    #[error(transparent)]
    Other(#[from] anyhow::Error),
}

impl From<sqlx::Error> for RepoError {
    fn from(err: sqlx::Error) -> Self {
        if let sqlx::Error::Database(db) = &err
            && db.is_unique_violation()
        {
            return Self::Conflict;
        }
        Self::Other(err.into())
    }
}
