use std::time::Duration;

use axum::Json;
use axum::extract::{FromRequest, Path, Query, Request, State};
use axum::http::StatusCode;
use axum::response::{Html, IntoResponse, Redirect, Response};

use super::dto::{
    ChangePasswordRequest, CredentialsRequest, ForgotPasswordRequest, OAuthCallbackQuery,
    OAuthExchangeRequest, OAuthNonceDto, OAuthStartQuery, OAuthTokenRequest, ProvidersDto,
    RefreshRequest, ResetPasswordRequest, RevokedSessions, SessionDto, VerifyEmailRequest,
};
use super::models::Account;
use super::session::{SessionMode, refresh_cookie};
use crate::app::AppState;
use crate::common::error::ApiError;
use crate::common::middleware::auth::AuthUser;
use crate::common::middleware::client_ip::ClientIp;

const MINUTE: Duration = Duration::from_secs(60);
const FIFTEEN_MINUTES: Duration = Duration::from_secs(15 * 60);
const HOUR: Duration = Duration::from_secs(60 * 60);

fn rate_key_email(email: &str) -> String {
    email.trim().to_lowercase().chars().take(254).collect()
}

pub async fn register(
    mode: SessionMode,
    State(state): State<AppState>,
    ClientIp(ip): ClientIp,
    Json(req): Json<CredentialsRequest>,
) -> Result<Response, ApiError> {
    state.limiter.check_for("register:ip", ip, 5, MINUTE)?;
    let session = state
        .auth
        .register(&req.email, &req.password, req.device)
        .await?;
    Ok(mode.issue(session))
}

pub async fn login(
    mode: SessionMode,
    State(state): State<AppState>,
    ClientIp(ip): ClientIp,
    Json(req): Json<CredentialsRequest>,
) -> Result<Response, ApiError> {
    let email = rate_key_email(&req.email);

    state.limiter.check_for("login:ip", ip, 10, MINUTE)?;
    state
        .limiter
        .check(&format!("login:ip-email:{ip}:{email}"), 5, MINUTE)?;
    // WARN: count failed attempts only, so spamming can't lock out the real user.
    let failures_key = format!("login:failures:{email}");
    state
        .limiter
        .ensure_below(&failures_key, 20, FIFTEEN_MINUTES)?;

    match state
        .auth
        .login(&req.email, &req.password, req.device)
        .await
    {
        Ok(session) => Ok(mode.issue(session)),
        Err(err) => {
            if matches!(err, ApiError::Unauthorized("invalid_credentials")) {
                state.limiter.record(&failures_key, FIFTEEN_MINUTES);
            }
            Err(err)
        }
    }
}

pub async fn refresh(
    mode: SessionMode,
    State(state): State<AppState>,
    ClientIp(ip): ClientIp,
    request: Request,
) -> Result<Response, ApiError> {
    #[derive(serde::Deserialize)]
    #[serde(deny_unknown_fields)]
    struct Empty {}

    let token = match mode {
        SessionMode::Native => match Json::<RefreshRequest>::from_request(request, &state).await {
            Ok(Json(req)) => req.refresh_token,
            Err(err) => return Ok(err.into_response()),
        },
        SessionMode::Cookie => {
            let token = refresh_cookie(request.headers()).map(str::to_owned);
            if let Err(err) = Json::<Empty>::from_request(request, &state).await {
                return Ok(err.into_response());
            }
            let Some(token) = token else {
                return Ok(mode.clear(ApiError::Unauthorized("invalid_refresh_token")));
            };
            token
        }
    };
    state.limiter.check_for("refresh:ip", ip, 30, MINUTE)?;
    match state.auth.refresh(&token).await {
        Ok(session) => Ok(mode.issue(session)),
        // INVARIANT: A concurrent refresh that lost rotation must not clear the winning cookie.
        Err(err @ ApiError::Unauthorized(_)) => Ok(mode.clear(err)),
        Err(err) => Err(err),
    }
}

pub async fn logout(
    mode: SessionMode,
    auth: AuthUser,
    State(state): State<AppState>,
) -> Result<Response, ApiError> {
    state.auth.logout(auth.device_id).await?;
    Ok(mode.clear(StatusCode::NO_CONTENT))
}

pub async fn change_password(
    auth: AuthUser,
    State(state): State<AppState>,
    Json(req): Json<ChangePasswordRequest>,
) -> Result<StatusCode, ApiError> {
    state
        .limiter
        .check_for("password:user", auth.user_id, 5, MINUTE)?;
    let failures_key = format!("password:failures:{}", auth.user_id);
    state
        .limiter
        .ensure_below(&failures_key, 10, FIFTEEN_MINUTES)?;
    let result = state
        .auth
        .change_password(
            auth.user_id,
            auth.device_id,
            &req.current_password,
            &req.new_password,
        )
        .await;
    if let Err(ApiError::BadRequest {
        code: "wrong_password",
        ..
    }) = &result
    {
        state.limiter.record(&failures_key, FIFTEEN_MINUTES);
    }
    result.map(|()| StatusCode::NO_CONTENT)
}

pub async fn account(
    auth: AuthUser,
    State(state): State<AppState>,
) -> Result<Json<Account>, ApiError> {
    Ok(Json(state.auth.account(auth.user_id).await?))
}

pub async fn send_verification(
    auth: AuthUser,
    State(state): State<AppState>,
) -> Result<StatusCode, ApiError> {
    let user = auth.user_id;
    state
        .limiter
        .check_for("verify-send:user", user, 1, MINUTE)?;
    state
        .limiter
        .check_for("verify-send:user-hour", user, 5, HOUR)?;
    state.auth.send_verification(user).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn verify_email(
    auth: AuthUser,
    State(state): State<AppState>,
    Json(req): Json<VerifyEmailRequest>,
) -> Result<StatusCode, ApiError> {
    state
        .limiter
        .check_for("verify:user", auth.user_id, 10, MINUTE)?;
    state.auth.verify_email(auth.user_id, &req.code).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn forgot_password(
    State(state): State<AppState>,
    ClientIp(ip): ClientIp,
    Json(req): Json<ForgotPasswordRequest>,
) -> Result<StatusCode, ApiError> {
    let email = rate_key_email(&req.email);
    state.limiter.check_for("forgot:ip", ip, 5, MINUTE)?;
    state
        .limiter
        .check_for("forgot:email", email, 3, FIFTEEN_MINUTES)?;
    state.auth.forgot_password(&req.email).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn reset_password(
    State(state): State<AppState>,
    ClientIp(ip): ClientIp,
    Json(req): Json<ResetPasswordRequest>,
) -> Result<StatusCode, ApiError> {
    let email = rate_key_email(&req.email);
    state.limiter.check_for("reset:ip", ip, 10, MINUTE)?;
    state
        .limiter
        .check_for("reset:email", email, 10, FIFTEEN_MINUTES)?;
    state
        .auth
        .reset_password(&req.email, &req.code, &req.new_password)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn list_sessions(
    auth: AuthUser,
    State(state): State<AppState>,
) -> Result<Json<Vec<SessionDto>>, ApiError> {
    let sessions = state.auth.sessions(auth.user_id).await?;
    Ok(Json(
        sessions
            .into_iter()
            .map(|d| SessionDto {
                id: d.id.to_string(),
                current: d.id == auth.device_id,
                name: d.name,
                platform: d.platform,
                created_at: d.created_at.timestamp(),
                last_seen_at: d.last_seen_at.timestamp(),
            })
            .collect(),
    ))
}

pub async fn revoke_session(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<StatusCode, ApiError> {
    let id = id.parse::<i64>().map_err(|_| ApiError::NotFound)?;
    state.auth.revoke_session(auth.user_id, id).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn revoke_other_sessions(
    auth: AuthUser,
    State(state): State<AppState>,
) -> Result<Json<RevokedSessions>, ApiError> {
    let revoked = state
        .auth
        .revoke_other_sessions(auth.user_id, auth.device_id)
        .await?;
    Ok(Json(RevokedSessions { revoked }))
}

pub async fn oauth_providers(State(state): State<AppState>) -> Json<ProvidersDto> {
    Json(ProvidersDto {
        providers: state.oauth.enabled(),
    })
}

pub async fn oauth_start(
    State(state): State<AppState>,
    ClientIp(ip): ClientIp,
    Path(provider): Path<String>,
    Query(q): Query<OAuthStartQuery>,
) -> Result<Redirect, ApiError> {
    state
        .limiter
        .check(&format!("oauth-start:ip:{}", ip), 20, MINUTE)?;
    let url = state
        .oauth
        .start(&provider, &q.redirect_uri, &q.code_challenge)
        .await?;
    Ok(Redirect::to(&url))
}

pub async fn oauth_callback(
    State(state): State<AppState>,
    ClientIp(ip): ClientIp,
    Path(provider): Path<String>,
    Query(q): Query<OAuthCallbackQuery>,
) -> Response {
    let result = match state
        .limiter
        .check(&format!("oauth-callback:ip:{}", ip), 20, MINUTE)
    {
        Ok(()) => {
            state
                .oauth
                .callback(
                    &provider,
                    q.state.as_deref().unwrap_or(""),
                    q.code.as_deref(),
                )
                .await
        }
        Err(e) => Err(e),
    };
    match result {
        Ok(url) => Redirect::to(&url).into_response(),
        Err(err) => {
            let (status, _, _) = err.describe();
            (
                status,
                Html(
                    "<!doctype html><meta charset=utf-8><title>Riftnet</title>\
                     <p style=\"font-family:system-ui;margin:3rem\">This login link expired or \
                     was already used. Go back to Riftnet and try again.</p>",
                ),
            )
                .into_response()
        }
    }
}

pub async fn oauth_exchange(
    mode: SessionMode,
    State(state): State<AppState>,
    ClientIp(ip): ClientIp,
    Json(req): Json<OAuthExchangeRequest>,
) -> Result<Response, ApiError> {
    state
        .limiter
        .check(&format!("oauth-exchange:ip:{}", ip), 20, MINUTE)?;
    let session = state
        .oauth
        .exchange(&req.code, &req.code_verifier, req.device)
        .await?;
    Ok(mode.issue(session))
}

pub async fn oauth_nonce(
    State(state): State<AppState>,
    ClientIp(ip): ClientIp,
    Path(provider): Path<String>,
) -> Result<Json<OAuthNonceDto>, ApiError> {
    state
        .limiter
        .check(&format!("oauth-start:ip:{}", ip), 20, MINUTE)?;
    Ok(Json(state.oauth.nonce(&provider).await?))
}

pub async fn oauth_token(
    mode: SessionMode,
    State(state): State<AppState>,
    ClientIp(ip): ClientIp,
    Path(provider): Path<String>,
    Json(req): Json<OAuthTokenRequest>,
) -> Result<Response, ApiError> {
    state
        .limiter
        .check(&format!("oauth-exchange:ip:{}", ip), 20, MINUTE)?;
    let session = state
        .oauth
        .token(&provider, &req.id_token, req.device)
        .await?;
    Ok(mode.issue(session))
}
