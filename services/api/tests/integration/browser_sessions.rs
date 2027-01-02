use reqwest::{RequestBuilder, Response, StatusCode, header::*};
use serde_json::{Value, json};

use crate::harness::{ALLOWED_ORIGIN, server};

fn post(path: &str) -> RequestBuilder {
    reqwest::Client::new()
        .post(format!("http://{}/auth/{path}", server().addr))
        .header("cf-connecting-ip", "192.0.2.91")
}

fn browser(path: &str) -> RequestBuilder {
    post(path)
        .header(ORIGIN, ALLOWED_ORIGIN)
        .header("X-RiftNet-Session", "cookie")
}

fn credentials() -> Value {
    json!({
        "email": format!("session-{}@example.test", rand::random::<u64>()),
        "password": "Session-Test-123!",
        "device": {"name": "integration", "platform": "web"}
    })
}

async fn issued(request: RequestBuilder) -> (String, Value) {
    let response = request.send().await.unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    let headers = response.headers();
    assert_eq!(headers[ACCESS_CONTROL_ALLOW_CREDENTIALS], "true");
    assert_eq!(headers[CACHE_CONTROL], "no-store");
    let mut parts = headers[SET_COOKIE].to_str().unwrap().split("; ");
    let cookie = parts.next().unwrap().to_owned();
    assert!(cookie.starts_with("__Host-riftnet-refresh="));
    let attrs: Vec<_> = parts.collect();
    for attr in [
        "Secure",
        "HttpOnly",
        "SameSite=Lax",
        "Path=/",
        "Max-Age=2592000",
    ] {
        assert!(attrs.contains(&attr));
    }
    assert!(
        !attrs
            .iter()
            .any(|a| a.to_ascii_lowercase().starts_with("domain="))
    );
    let body = response.json::<Value>().await.unwrap();
    assert!(body.get("refresh_token").is_none());
    assert!(body["access_token"].is_string());
    assert!(body["access_expires_at"].is_number());
    assert!(body["user"]["id"].is_string());
    (cookie, body)
}

fn cleared(response: Response, status: StatusCode) {
    assert_eq!(response.status(), status);
    let cookie = response.headers()[SET_COOKIE].to_str().unwrap();
    assert!(cookie.starts_with("__Host-riftnet-refresh=;"));
    assert!(cookie.contains("Max-Age=0;"));
}

fn reload(cookie: &str) -> RequestBuilder {
    browser("refresh").header(COOKIE, cookie).json(&json!({}))
}

#[tokio::test]
#[ignore = "needs infra: docker compose up"]
async fn browser_reload_rotates_and_logout_revokes_the_persistent_session() {
    let credentials = credentials();
    let (first, session) = issued(browser("register").json(&credentials)).await;
    let (second, restored) = issued(reload(&first)).await;
    assert_ne!(first, second);
    assert_eq!(session["user"]["id"], restored["user"]["id"]);
    let loser = reload(&first).send().await.unwrap();
    assert_eq!(loser.status(), StatusCode::CONFLICT);
    assert!(!loser.headers().contains_key(SET_COOKIE));
    let (third, latest) = issued(reload(&second)).await;
    let logout = || browser("logout").header(COOKIE, &third);
    assert_eq!(
        logout().send().await.unwrap().status(),
        StatusCode::UNAUTHORIZED
    );
    cleared(
        logout()
            .bearer_auth(latest["access_token"].as_str().unwrap())
            .send()
            .await
            .unwrap(),
        StatusCode::NO_CONTENT,
    );
    cleared(
        reload(&third).send().await.unwrap(),
        StatusCode::UNAUTHORIZED,
    );
    let (new, logged_in) = issued(
        post("login")
            .header(ORIGIN, "http://localhost:7104")
            .header("X-RiftNet-Session", "cookie")
            .json(&credentials),
    )
    .await;
    assert_ne!(new, third);
    assert_eq!(logged_in["user"]["id"], session["user"]["id"]);
}

#[tokio::test]
#[ignore = "needs infra: docker compose up"]
async fn cookie_mode_requires_a_trusted_web_origin_and_explicit_header() {
    let (cookie, session) = issued(browser("register").json(&credentials())).await;
    for path in [
        "register",
        "login",
        "oauth/exchange",
        "oauth/google/token",
        "refresh",
        "logout",
    ] {
        for origin in [
            None,
            Some("null"),
            Some("app://riftnet"),
            Some("https://app.example.test.invalid"),
        ] {
            let mut request = post(path)
                .header("X-RiftNet-Session", "cookie")
                .header(COOKIE, &cookie)
                .bearer_auth(session["access_token"].as_str().unwrap())
                .json(&json!({}));
            if let Some(origin) = origin {
                request = request.header(ORIGIN, origin);
            }
            let response = request.send().await.unwrap();
            assert_eq!(response.status(), StatusCode::FORBIDDEN);
            assert!(!response.headers().contains_key(SET_COOKIE));
            assert!(
                !response
                    .headers()
                    .contains_key(ACCESS_CONTROL_ALLOW_CREDENTIALS)
            );
        }
    }
    for request in [
        post("refresh")
            .header(ORIGIN, ALLOWED_ORIGIN)
            .header(COOKIE, &cookie)
            .json(&json!({})),
        browser("refresh")
            .header(COOKIE, &cookie)
            .json(&json!({"refresh_token": "ignored"})),
        reload(&cookie).header(ORIGIN, "https://other.invalid"),
        reload(&cookie).header("X-RiftNet-Session", "invalid"),
    ] {
        let response = request.send().await.unwrap();
        assert!(response.status().is_client_error());
        assert!(!response.headers().contains_key(SET_COOKIE));
    }
    issued(reload(&cookie)).await;
    cleared(
        reload("__Host-riftnet-refresh=invalid")
            .send()
            .await
            .unwrap(),
        StatusCode::UNAUTHORIZED,
    );
}

#[tokio::test]
#[ignore = "needs infra: docker compose up"]
async fn native_json_refresh_still_works_without_cookie_mode() {
    let response = post("register").json(&credentials()).send().await.unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    assert!(!response.headers().contains_key(SET_COOKIE));
    let token = response.json::<Value>().await.unwrap()["refresh_token"]
        .as_str()
        .unwrap()
        .to_owned();
    let response = post("refresh")
        .json(&json!({"refresh_token": token}))
        .send()
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    assert!(!response.headers().contains_key(SET_COOKIE));
    let refreshed = response.json::<Value>().await.unwrap();
    assert!(refreshed["refresh_token"].is_string());
    assert_ne!(refreshed["refresh_token"], token);
}
