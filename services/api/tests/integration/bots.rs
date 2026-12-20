use reqwest::StatusCode;
use serde_json::{Value, json};

use crate::harness::*;

async fn create_bot(http: &Http, owner: &TestUser, name: &str) -> reqwest::Response {
    http.post(owner, "/bots")
        .json(&json!({ "name": name }))
        .send()
        .await
        .unwrap()
}

async fn db() -> sqlx::PgPool {
    sqlx::PgPool::connect(&server().database_url).await.unwrap()
}

#[tokio::test]
#[ignore = "needs infra: docker compose up"]
async fn creating_a_bot_creates_its_user() {
    let http = Http::new();
    let owner = seed_user().await;
    let response = create_bot(&http, &owner, "  Helper  ").await;
    assert_eq!(response.status(), StatusCode::CREATED);
    let bot: Value = response.json().await.unwrap();
    assert_eq!(bot["name"], "Helper");
    let id: i64 = bot["id"].as_str().unwrap().parse().unwrap();

    let db = db().await;
    let (is_bot, display_name, username): (bool, Option<String>, Option<String>) =
        sqlx::query_as("SELECT is_bot, display_name, username FROM users WHERE id = $1")
            .bind(id)
            .fetch_one(&db)
            .await
            .unwrap();
    assert!(is_bot);
    assert_eq!(display_name.as_deref(), Some("Helper"));
    assert_eq!(username, None);

    let profile: Value = http
        .get(&owner, &format!("/users/{id}"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(profile["display_name"], "Helper");

    let listed: Value = http
        .get(&owner, "/bots")
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(listed[0]["name"], "Helper");
    db.close().await;
}

#[tokio::test]
#[ignore = "needs infra: docker compose up"]
async fn bot_names_follow_display_name_limits() {
    let http = Http::new();
    let owner = seed_user().await;
    let too_long = "b".repeat(33);
    assert_eq!(
        create_bot(&http, &owner, &too_long).await.status(),
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        create_bot(&http, &owner, "bad\u{7}name").await.status(),
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        create_bot(&http, &owner, &"b".repeat(32)).await.status(),
        StatusCode::CREATED
    );
}

#[tokio::test]
#[ignore = "needs infra: docker compose up"]
async fn bot_key_authenticates_as_the_bot_user() {
    let http = Http::new();
    let owner = seed_user().await;
    let bot: Value = create_bot(&http, &owner, "Keyed")
        .await
        .json()
        .await
        .unwrap();
    let id = bot["id"].as_str().unwrap();
    let issued: Value = http
        .post(&owner, &format!("/bots/{id}/keys"))
        .json(&json!({ "name": "ci" }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let token = issued["token"].as_str().unwrap();
    assert!(token.starts_with("rift_bot_"));

    let as_bot = TestUser {
        id: id.parse().unwrap(),
        username: String::new(),
        token: token.to_string(),
    };
    let me: Value = http
        .get(&as_bot, "/bot/me")
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(me["id"], id);
    assert_eq!(me["name"], "Keyed");
}

#[tokio::test]
#[ignore = "needs infra: docker compose up"]
async fn deleting_the_owner_deletes_the_bot_user() {
    let http = Http::new();
    let owner = seed_user().await;
    let bot: Value = create_bot(&http, &owner, "Orphan")
        .await
        .json()
        .await
        .unwrap();
    let id: i64 = bot["id"].as_str().unwrap().parse().unwrap();

    let db = db().await;
    sqlx::query("DELETE FROM users WHERE id = $1")
        .bind(owner.id)
        .execute(&db)
        .await
        .unwrap();
    let left: bool = sqlx::query_scalar("SELECT EXISTS (SELECT FROM users WHERE id = $1)")
        .bind(id)
        .fetch_one(&db)
        .await
        .unwrap();
    assert!(!left);
    db.close().await;
}
