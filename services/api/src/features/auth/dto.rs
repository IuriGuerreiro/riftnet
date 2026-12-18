use serde::{Deserialize, Serialize};

use super::models::NewDevice;

#[derive(Deserialize)]
pub struct CredentialsRequest {
    pub email: String,
    pub password: String,
    pub device: NewDevice,
}

impl std::fmt::Debug for CredentialsRequest {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("CredentialsRequest")
            .field("email", &self.email)
            .field("password", &"<redacted>")
            .finish()
    }
}

#[derive(Deserialize)]
pub struct ChangePasswordRequest {
    pub current_password: String,
    pub new_password: String,
}

impl std::fmt::Debug for ChangePasswordRequest {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("ChangePasswordRequest { .. }")
    }
}

#[derive(Deserialize)]
pub struct SendEmailChangeRequest {
    pub email: String,
    pub current_password: String,
}

#[derive(Deserialize)]
pub struct ChangeEmailRequest {
    pub email: String,
    pub code: String,
}

#[derive(Deserialize)]
pub struct VerifyEmailRequest {
    pub code: String,
}

#[derive(Deserialize)]
pub struct ForgotPasswordRequest {
    pub email: String,
}

#[derive(Deserialize)]
pub struct ResetPasswordRequest {
    pub email: String,
    pub code: String,
    pub new_password: String,
}

impl std::fmt::Debug for ResetPasswordRequest {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("ResetPasswordRequest { .. }")
    }
}

#[derive(Serialize)]
pub struct SessionDto {
    pub id: String,
    pub name: String,
    pub platform: String,
    pub created_at: i64,
    pub last_seen_at: i64,
    pub current: bool,
}

#[derive(Serialize)]
pub struct RevokedSessions {
    pub revoked: usize,
}

#[derive(Serialize)]
pub struct ProvidersDto {
    pub providers: Vec<&'static str>,
}

#[derive(Deserialize)]
pub struct OAuthStartQuery {
    pub redirect_uri: String,
    pub code_challenge: String,
}

#[derive(Deserialize)]
pub struct OAuthCallbackQuery {
    pub state: Option<String>,
    pub code: Option<String>,
}

#[derive(Deserialize)]
pub struct OAuthExchangeRequest {
    pub code: String,
    pub code_verifier: String,
    pub device: NewDevice,
}

#[derive(Serialize)]
pub struct OAuthNonceDto {
    pub client_id: String,
    pub nonce: String,
}

#[derive(Deserialize)]
pub struct OAuthTokenRequest {
    pub id_token: String,
    pub device: NewDevice,
}

#[derive(Deserialize)]
pub struct RefreshRequest {
    pub refresh_token: String,
}
