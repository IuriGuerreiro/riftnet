use reqwest::StatusCode;
use serde_json::json;

use crate::harness::*;

async fn failed_login(http: &Http, user: &TestUser, visitor: &str, attempt: u32) -> StatusCode {
    http.post(user, "/auth/login")
        .header("cf-connecting-ip", visitor)
        .json(&json!({
            "email": format!("{}-{attempt}@example.test", user.username),
            "password": "wrong-Password-1",
            "device": { "name": "it", "platform": "web" },
        }))
        .send()
        .await
        .expect("http")
        .status()
}

#[tokio::test]
#[ignore = "needs infra: docker compose up"]
async fn signed_out_tokens_stop_working_at_once() {
    let http = Http::new();
    let user = seed_user().await;
    expect_status(http.get(&user, "/me"), StatusCode::OK).await;

    expect_status(http.post(&user, "/auth/logout"), StatusCode::NO_CONTENT).await;

    expect_status(http.get(&user, "/me"), StatusCode::UNAUTHORIZED).await;
    let password = json!({ "current_password": "", "new_password": "Brand-New-Pass-1" });
    expect_status(
        http.post(&user, "/auth/password").json(&password),
        StatusCode::UNAUTHORIZED,
    )
    .await;
}

#[tokio::test]
#[ignore = "needs infra: docker compose up"]
async fn one_visitor_cannot_use_up_the_login_limit_for_everyone() {
    let http = Http::new();
    let user = seed_user().await;
    let mut noisy = Vec::new();
    for attempt in 0..11 {
        noisy.push(failed_login(&http, &user, "203.0.113.1", attempt).await);
    }
    assert_eq!(noisy.last(), Some(&StatusCode::TOO_MANY_REQUESTS));

    let other = failed_login(&http, &user, "203.0.113.2", 99).await;
    assert_eq!(other, StatusCode::UNAUTHORIZED);
}
