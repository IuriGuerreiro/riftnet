use serde::{Deserialize, Serialize};

use crate::features::users::dto::UserDto;

#[derive(Deserialize)]
pub struct DeviceInfo {
    pub name: String,
    pub platform: String,
}

#[derive(Deserialize)]
pub struct CredentialsRequest {
    pub email: String,
    pub password: String,
    pub device: DeviceInfo,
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

#[derive(Serialize)]
pub struct AccountDto {
    pub email: Option<String>,
    pub email_verified: bool,
    pub has_password: bool,
    pub providers: Vec<String>,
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
    pub device: DeviceInfo,
}

#[derive(Deserialize)]
pub struct RefreshRequest {
    pub refresh_token: String,
}

#[derive(Serialize)]
pub struct SessionResponse {
    pub access_token: String,
    pub access_expires_at: i64,
    pub refresh_token: String,
    pub user: UserDto,
}
