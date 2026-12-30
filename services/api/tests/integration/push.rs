use std::path::Path;
use std::process::Command;
use std::sync::Mutex;
use std::time::Duration;

use api::features::push::fcm::ServiceAccount;
use api::features::push::models::Preview;
use api::features::push::repository::{PgPushRepo, PushRepo};
use axum::http::{HeaderMap, StatusCode as AxumStatus};
use axum::{Json, Router, routing::post};
use protocol::v1::{self, envelope::Payload};
use reqwest::StatusCode;
use serde_json::{Value, json};

use crate::harness::*;

const PATH: &str = "/me/push";
const SETTINGS: &str = "/me/settings/notifications";
const DEAD: &str = "dead-";
const FLAKY: &str = "flaky-";

static SENT: Mutex<Vec<Value>> = Mutex::new(Vec::new());

pub async fn fake_fcm(dir: &Path) -> anyhow::Result<ServiceAccount> {
    std::fs::create_dir_all(dir)?;
    let key = dir.join("fcm.pem");
    let made = Command::new("openssl")
        .args(["genpkey", "-quiet", "-algorithm", "RSA"])
        .args(["-pkeyopt", "rsa_keygen_bits:2048", "-out"])
        .arg(&key)
        .status()?;
    anyhow::ensure!(made.success(), "openssl could not make a key");

    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await?;
    let base = format!("http://{}", listener.local_addr()?);
    let app = Router::new()
        .route("/token", post(login))
        .route("/v1/projects/it/messages:send", post(send));
    tokio::spawn(async move { axum::serve(listener, app).await });
    Ok(ServiceAccount {
        project_id: "it".into(),
        client_email: "it@example.test".into(),
        private_key: std::fs::read_to_string(key)?,
        token_uri: format!("{base}/token"),
        api_url: base,
    })
}

async fn login(body: String) -> (AxumStatus, Json<Value>) {
    let signed = body
        .split('&')
        .find_map(|field| field.strip_prefix("assertion="))
        .is_some_and(|jwt| jwt.split('.').filter(|part| !part.is_empty()).count() == 3);
    if !signed {
        return (AxumStatus::BAD_REQUEST, Json(json!({})));
    }
    let token = json!({ "access_token": "fake-access", "expires_in": 3600 });
    (AxumStatus::OK, Json(token))
}

async fn send(headers: HeaderMap, Json(body): Json<Value>) -> (AxumStatus, Json<Value>) {
    if headers["authorization"] != "Bearer fake-access" {
        return (AxumStatus::UNAUTHORIZED, Json(json!({})));
    }
    let message = body["message"].clone();
    let token = message["token"].as_str().unwrap();
    let dead = token.starts_with(DEAD);
    let flaky = token.starts_with(FLAKY) && message["data"]["kind"] == "clear";
    let tries = {
        let mut sent = SENT.lock().unwrap();
        sent.push(message.clone());
        sent.iter().filter(|m| **m == message).count()
    };
    if flaky && tries <= 2 {
        return (AxumStatus::SERVICE_UNAVAILABLE, Json(json!({})));
    }
    if dead {
        let details = json!([{ "errorCode": "UNREGISTERED" }]);
        let error = json!({ "error": { "details": details } });
        return (AxumStatus::NOT_FOUND, Json(error));
    }
    (AxumStatus::OK, Json(json!({ "name": "ok" })))
}

struct Phone {
    user: TestUser,
    token: String,
}

impl Phone {
    async fn new(http: &Http, prefix: &str, preview: &str) -> Self {
        let user = seed_user().await;
        let token = format!("{prefix}{}", user.id);
        sql(
            "INSERT INTO refresh_tokens (id, device_id, token_hash, expires_at) \
             VALUES ($1, $1 + 1, int8send($1), now() + interval '1 day')",
            user.id,
        )
        .await;
        register(http, &user, &token, preview).await;
        Self { user, token }
    }

    fn received(&self) -> Vec<Value> {
        let sent = SENT.lock().unwrap();
        sent.iter()
            .filter(|message| message["token"] == self.token.as_str())
            .cloned()
            .collect()
    }

    async fn wait_for(&self, count: usize) -> Value {
        for _ in 0..100 {
            let received = self.received();
            if received.len() >= count {
                assert_eq!(received.len(), count);
                return received[count - 1].clone();
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        panic!("push {count} never came: {:?}", self.received());
    }
}

async fn sql(statement: &str, id: i64) {
    let db = sqlx::PgPool::connect(&server().database_url).await.unwrap();
    sqlx::query(statement).bind(id).execute(&db).await.unwrap();
    db.close().await;
}

async fn register(http: &Http, user: &TestUser, token: &str, preview: &str) {
    let body = json!({ "token": token, "preview": preview });
    expect_status(http.put(user, PATH).json(&body), StatusCode::NO_CONTENT).await;
}

async fn say(client: &mut Client, conversation_id: u64, text: &str) -> v1::Message {
    let reply = client
        .request(Payload::SendMessage(v1::SendMessage {
            conversation_id,
            content: text.as_bytes().to_vec(),
            nonce: format!("{text:.40}"),
            ..Default::default()
        }))
        .await;
    let Payload::MessageAck(ack) = reply else {
        panic!("expected an ack, got {reply:?}")
    };
    ack.message.unwrap()
}

#[tokio::test]
#[ignore = "needs infra: docker compose up"]
async fn a_dm_reaches_the_phone_and_reading_it_clears_it() {
    let http = Http::new();
    let author = seed_user().await;
    let phone = Phone::new(&http, "live-", "full").await;
    let mut alice = Client::connect(&author).await;
    let mut bob = Client::connect(&phone.user).await;
    let dm = open_dm(&mut alice, &phone.user).await;

    let message = say(&mut alice, dm.id, "hello there").await;
    let push = phone.wait_for(1).await;
    assert_eq!(push["android"]["priority"], "HIGH");
    let tag = format!("conv:{}", dm.id);
    assert_eq!(push["data"]["tag"], tag.as_str());
    assert_eq!(push["data"]["title"], author.username.as_str());
    assert_eq!(push["data"]["message"], "hello there");

    for _ in 0..2 {
        bob.request(Payload::MarkRead(v1::MarkRead {
            conversation_id: dm.id,
            seq: message.seq,
        }))
        .await;
    }
    let clear = phone.wait_for(2).await;
    assert_eq!(clear["data"], json!({ "kind": "clear", "tag": tag }));
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert_eq!(phone.received().len(), 2);
}

#[tokio::test]
#[ignore = "needs infra: docker compose up"]
async fn a_clear_that_failed_is_sent_again_on_the_next_read() {
    let http = Http::new();
    let author = seed_user().await;
    let phone = Phone::new(&http, FLAKY, "full").await;
    let mut alice = Client::connect(&author).await;
    let mut bob = Client::connect(&phone.user).await;
    let dm = open_dm(&mut alice, &phone.user).await;
    let message = say(&mut alice, dm.id, "hello").await;
    phone.wait_for(1).await;

    let read = Payload::MarkRead(v1::MarkRead {
        conversation_id: dm.id,
        seq: message.seq,
    });
    bob.request(read.clone()).await;
    phone.wait_for(3).await;
    tokio::time::sleep(Duration::from_millis(300)).await;
    bob.request(read.clone()).await;
    phone.wait_for(4).await;
    tokio::time::sleep(Duration::from_millis(300)).await;
    bob.request(read).await;
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert_eq!(phone.received().len(), 4);
}

#[tokio::test]
#[ignore = "needs infra: docker compose up"]
async fn silenced_phones_get_nothing() {
    let http = Http::new();
    let author = seed_user().await;
    let mut alice = Client::connect(&author).await;
    let mut phones = Vec::new();
    for case in ["off", "muted", "dnd", "logged-out", "expired", "turned-off"] {
        let phone = Phone::new(&http, "quiet-", "full").await;
        let (id, user) = (phone.user.id, &phone.user);
        let dm = open_dm(&mut alice, user).await;
        let mute = format!("{SETTINGS}/conversations/{}", dm.id);
        match case {
            "off" => {
                let body = json!({ "messages": false });
                expect_status(http.patch(user, SETTINGS).json(&body), StatusCode::OK).await;
            }
            "muted" => {
                let body = json!({ "muted": true });
                expect_status(http.put(user, &mute).json(&body), StatusCode::OK).await;
            }
            "dnd" => {
                let body = json!({ "presence": "do_not_disturb" });
                let path = "/me/settings/presence";
                expect_status(http.put(user, path).json(&body), StatusCode::OK).await;
            }
            "logged-out" => {
                expect_status(http.post(user, "/auth/logout"), StatusCode::NO_CONTENT).await;
            }
            "turned-off" => {
                expect_status(http.delete(user, PATH), StatusCode::NO_CONTENT).await;
            }
            "expired" => {
                let statement =
                    "UPDATE refresh_tokens SET expires_at = now() WHERE device_id = $1 + 1";
                sql(statement, id).await;
            }
            _ => unreachable!(),
        }
        phones.push((case, phone, dm.id));
    }
    let watcher = Phone::new(&http, "live-", "sender").await;
    let last = open_dm(&mut alice, &watcher.user).await;

    for (case, _, dm) in &phones {
        say(&mut alice, *dm, case).await;
    }
    say(&mut alice, last.id, "the secret").await;
    let push = watcher.wait_for(1).await;
    assert_eq!(push["data"]["message"], "New message");
    assert!(!push.to_string().contains("secret"));
    tokio::time::sleep(Duration::from_millis(500)).await;
    for (case, phone, _) in &phones {
        assert!(phone.received().is_empty(), "{case} got a push");
    }
}

#[tokio::test]
#[ignore = "needs infra: docker compose up"]
async fn group_pushes_skip_people_who_blocked_the_author() {
    let http = Http::new();
    let author = seed_user().await;
    let friend = Phone::new(&http, "live-", "full").await;
    let blocker = Phone::new(&http, "quiet-", "full").await;
    let mut alice = Client::connect(&author).await;
    let group = conversation(
        alice
            .request(Payload::CreateGroup(v1::CreateGroup {
                name: "Crew".into(),
                usernames: vec![friend.user.username.clone(), blocker.user.username.clone()],
                nonce: String::new(),
            }))
            .await,
    );
    let db = sqlx::PgPool::connect(&server().database_url).await.unwrap();
    sqlx::query("INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)")
        .bind(blocker.user.id)
        .bind(author.id)
        .execute(&db)
        .await
        .unwrap();
    db.close().await;

    say(&mut alice, group.id, "raid time").await;
    let push = friend.wait_for(1).await;
    let title = format!("{} in Crew", author.username);
    assert_eq!(push["data"]["title"], title.as_str());
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert!(blocker.received().is_empty());
}

#[tokio::test]
#[ignore = "needs infra: docker compose up"]
async fn friend_requests_alert_then_clear_when_answered() {
    let http = Http::new();
    let author = seed_user().await;
    let phone = Phone::new(&http, "live-", "hidden").await;
    let body = json!({ "username": phone.user.username });
    let request = http.post(&author, "/friends/requests").json(&body);
    expect_status(request, StatusCode::OK).await;
    let push = phone.wait_for(1).await;
    assert_eq!(push["data"]["title"], "Riftnet");
    assert!(!push.to_string().contains(&author.username));

    let accept = format!("/friends/requests/{}/accept", author.id);
    expect_status(http.post(&phone.user, &accept), StatusCode::OK).await;
    let clear = phone.wait_for(2).await;
    assert_eq!(clear["data"]["kind"], "clear");
    assert_eq!(clear["android"]["priority"], "NORMAL");
}

#[tokio::test]
#[ignore = "needs infra: docker compose up"]
async fn dead_and_moved_tokens_stop_getting_pushes() {
    let http = Http::new();
    let author = seed_user().await;
    let mut alice = Client::connect(&author).await;

    let gone = Phone::new(&http, DEAD, "full").await;
    let dm = open_dm(&mut alice, &gone.user).await;
    say(&mut alice, dm.id, "one").await;
    gone.wait_for(1).await;
    tokio::time::sleep(Duration::from_millis(300)).await;
    say(&mut alice, dm.id, "two").await;

    let old = Phone::new(&http, "live-", "full").await;
    let new = Phone::new(&http, "live-", "full").await;
    register(&http, &new.user, &old.token, "full").await;
    let dm = open_dm(&mut alice, &old.user).await;
    say(&mut alice, dm.id, "for the old account").await;
    let dm = open_dm(&mut alice, &new.user).await;
    say(&mut alice, dm.id, "for the new account").await;
    let push = old.wait_for(1).await;
    assert_eq!(push["data"]["message"], "for the new account");
    assert_eq!(gone.received().len(), 1);
}

#[tokio::test]
#[ignore = "needs infra: docker compose up"]
async fn registering_needs_a_login_and_a_sane_token() {
    let http = Http::new();
    let user = seed_user().await;
    for token in [String::new(), "x".repeat(5000)] {
        let body = json!({ "token": token, "preview": "full" });
        expect_status(http.put(&user, PATH).json(&body), StatusCode::BAD_REQUEST).await;
    }
    let body = json!({ "token": "t", "preview": "everything" });
    let request = http.put(&user, PATH).json(&body);
    expect_status(request, StatusCode::UNPROCESSABLE_ENTITY).await;
    let anonymous = reqwest::Client::new()
        .put(format!("http://{}{PATH}", server().addr))
        .json(&json!({ "token": "t", "preview": "full" }));
    expect_status(anonymous, StatusCode::UNAUTHORIZED).await;
}

#[tokio::test]
#[ignore = "needs infra: docker compose up"]
async fn a_login_revoked_midway_cannot_take_a_token() {
    let http = Http::new();
    let author = seed_user().await;
    let owner = Phone::new(&http, "live-", "full").await;
    let revoked = seed_user().await;
    sql(
        "UPDATE devices SET revoked_at = now() WHERE id = $1 + 1",
        revoked.id,
    )
    .await;
    let db = sqlx::PgPool::connect(&server().database_url).await.unwrap();
    let repo = PgPushRepo::new(db.clone());
    let saved = repo.save(revoked.id + 1, &owner.token, Preview::Full).await;
    assert!(!saved.unwrap());
    db.close().await;

    let mut alice = Client::connect(&author).await;
    let dm = open_dm(&mut alice, &owner.user).await;
    say(&mut alice, dm.id, "still mine").await;
    owner.wait_for(1).await;
}
