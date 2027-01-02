use axum::Json;
use axum::extract::FromRequestParts;
use axum::http::{HeaderMap, HeaderValue, header, request::Parts};
use axum::response::{IntoResponse, Response};

use super::service::Session;
use super::tokens::REFRESH_TTL_DAYS;
use crate::app::AppState;
use crate::common::error::ApiError;

pub const SESSION_HEADER: &str = "x-riftnet-session";
const COOKIE: &str = "__Host-riftnet-refresh";

pub enum SessionMode {
    Native,
    Cookie,
}

impl FromRequestParts<AppState> for SessionMode {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, ApiError> {
        let mut modes = parts.headers.get_all(SESSION_HEADER).iter();
        let Some(mode) = modes.next() else {
            return Ok(Self::Native);
        };
        let mut origins = parts.headers.get_all(header::ORIGIN).iter();
        if mode != "cookie"
            || modes.next().is_some()
            || !origins
                .next()
                .is_some_and(|origin| state.web_origins.contains(origin))
            || origins.next().is_some()
        {
            return Err(ApiError::forbidden(
                "invalid_session_origin",
                "untrusted session request",
            ));
        }
        Ok(Self::Cookie)
    }
}

impl SessionMode {
    pub fn issue(&self, session: Session) -> Response {
        match self {
            Self::Native => Json(session).into_response(),
            Self::Cookie => {
                let body = Json(serde_json::json!({
                    "access_token": session.access_token,
                    "access_expires_at": session.access_expires_at,
                    "user": session.user,
                }));
                with_cookie(body, &session.refresh_token, REFRESH_TTL_DAYS * 86400)
            }
        }
    }

    pub fn clear(&self, response: impl IntoResponse) -> Response {
        match self {
            Self::Native => response.into_response(),
            Self::Cookie => with_cookie(response, "", 0),
        }
    }
}

fn with_cookie(body: impl IntoResponse, token: &str, seconds: i64) -> Response {
    let value =
        format!("{COOKIE}={token}; Path=/; Max-Age={seconds}; Secure; HttpOnly; SameSite=Lax");
    let mut response = body.into_response();
    response.headers_mut().insert(
        header::SET_COOKIE,
        HeaderValue::from_str(&value).expect("base64 refresh token"),
    );
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

pub fn refresh_cookie(headers: &HeaderMap) -> Option<&str> {
    let mut tokens = headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|line| line.to_str().ok())
        .flat_map(|line| line.split(';'))
        .filter_map(|pair| pair.trim().split_once('='))
        .filter_map(|(name, value)| (name == COOKIE).then_some(value));
    let token = tokens.next()?;
    (!token.is_empty() && tokens.next().is_none()).then_some(token)
}
