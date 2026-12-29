use protocol::v1::{self, envelope::Payload};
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

async fn bot_with_key(http: &Http, owner: &TestUser, name: &str) -> (TestUser, String) {
    let bot: Value = create_bot(http, owner, name).await.json().await.unwrap();
    let id = bot["id"].as_str().unwrap();
    let issued: Value = http
        .post(owner, &format!("/bots/{id}/keys"))
        .json(&json!({ "name": "test" }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let user = TestUser {
        id: id.parse().unwrap(),
        username: name.to_string(),
        token: issued["token"].as_str().unwrap().to_string(),
    };
    (user, issued["key"]["id"].as_str().unwrap().to_string())
}

async fn create_server(http: &Http, owner: &TestUser) -> (String, u64) {
    let created: Value = http
        .post(owner, "/servers")
        .json(&json!({ "name": "Bot home" }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    (
        created["server"]["id"].as_str().unwrap().to_string(),
        created["default_channel"]["id"]
            .as_str()
            .unwrap()
            .parse()
            .unwrap(),
    )
}

fn send_to(channel_id: u64, text: &str) -> Payload {
    Payload::SendChannelMessage(v1::SendChannelMessage {
        channel_id,
        text: text.into(),
        nonce: text.into(),
        ..Default::default()
    })
}

fn channel_text(want: &'static str) -> impl FnMut(&Payload) -> Option<v1::ChannelMessage> {
    move |p| match p {
        Payload::ChannelMessage(m) if m.text == want => Some(m.clone()),
        _ => None,
    }
}

fn updated(payload: &Payload) -> Option<()> {
    matches!(payload, Payload::ServerUpdated(_)).then_some(())
}

#[tokio::test]
#[ignore = "needs infra: docker compose up"]
async fn a_bot_chats_in_a_server_it_was_added_to() {
    let http = Http::new();
    let owner = seed_user().await;
    let (bot, key_id) = bot_with_key(&http, &owner, "Chatty").await;
    let (server_id, channel_id) = create_server(&http, &owner).await;
    let mut owner_ws = Client::connect(&owner).await;
    let mut bot_ws = Client::connect(&bot).await;

    let outside = bot_ws.request(send_to(channel_id, "too early")).await;
    assert_eq!(error_code(&outside), "channel_not_found");

    let membership = format!("/bots/{}/servers/{server_id}", bot.id);
    for _ in 0..2 {
        let added = http.put(&owner, &membership).send().await.unwrap();
        assert_eq!(added.status(), StatusCode::NO_CONTENT);
    }
    owner_ws.push(updated).await;

    let servers: Value = http
        .get(&bot, "/bot/servers")
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(servers[0]["id"], server_id);
    assert_eq!(servers[0]["is_owner"], false);
    let channels: Value = http
        .get(&bot, &format!("/bot/servers/{server_id}/channels"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(channels[0]["id"], channel_id.to_string());

    owner_ws.request(send_to(channel_id, "!ping")).await;
    let heard = bot_ws.push(channel_text("!ping")).await;
    assert!(!heard.author_is_bot);

    bot_ws.request(send_to(channel_id, "pong")).await;
    let reply = owner_ws.push(channel_text("pong")).await;
    assert!(reply.author_is_bot);
    assert_eq!(reply.author_name, "Chatty");
    assert_eq!(reply.author_id, bot.id as u64);

    let removed = http.delete(&owner, &membership).send().await.unwrap();
    assert_eq!(removed.status(), StatusCode::NO_CONTENT);
    let gone = bot_ws.request(send_to(channel_id, "still here?")).await;
    assert_eq!(error_code(&gone), "channel_not_found");

    let revoked = http
        .delete(&owner, &format!("/bots/{}/keys/{key_id}", bot.id))
        .send()
        .await
        .unwrap();
    assert_eq!(revoked.status(), StatusCode::NO_CONTENT);
    assert_eq!(bot_ws.closed().await, 4003);
    owner_ws.close().await;
}

#[tokio::test]
#[ignore = "needs infra: docker compose up"]
async fn only_someone_who_owns_both_can_add_a_bot() {
    let http = Http::new();
    let owner = seed_user().await;
    let stranger = seed_user().await;
    let (bot, _) = bot_with_key(&http, &owner, "Private").await;
    let (own_server, _) = create_server(&http, &owner).await;
    let (other_server, _) = create_server(&http, &stranger).await;

    for (user, server_id) in [
        (&owner, &other_server),
        (&stranger, &other_server),
        (&stranger, &own_server),
    ] {
        let path = format!("/bots/{}/servers/{server_id}", bot.id);
        let denied = http.put(user, &path).send().await.unwrap();
        assert_eq!(denied.status(), StatusCode::NOT_FOUND);
    }

    let path = format!("/bots/{}/servers/{own_server}", bot.id);
    let banned = http
        .post(&owner, &format!("/servers/{own_server}/bans/{}", bot.id))
        .send()
        .await
        .unwrap();
    assert_eq!(banned.status(), StatusCode::NO_CONTENT);
    let denied = http.put(&owner, &path).send().await.unwrap();
    assert_eq!(denied.status(), StatusCode::CONFLICT);
}

#[tokio::test]
#[ignore = "needs infra: docker compose up"]
async fn a_bot_key_only_opens_bot_features() {
    let http = Http::new();
    let owner = seed_user().await;
    let (bot, _) = bot_with_key(&http, &owner, "Limited").await;

    for path in ["/bots", "/servers", "/friends", "/me"] {
        let denied = http.get(&bot, path).send().await.unwrap();
        assert_eq!(denied.status(), StatusCode::UNAUTHORIZED, "{path}");
    }

    let mut ws = Client::connect(&bot).await;
    let dm = ws
        .request(Payload::OpenDm(v1::OpenDm {
            username: owner.username.clone(),
        }))
        .await;
    assert_eq!(error_code(&dm), "not_for_bots");
    let typing = Payload::StartTyping(v1::StartTyping { conversation_id: 1 });
    assert_eq!(error_code(&ws.request(typing).await), "not_for_bots");
    ws.close().await;
}

#[tokio::test]
#[ignore = "needs infra: docker compose up"]
async fn a_revoked_key_disconnects_even_if_the_notice_is_lost() {
    let http = Http::new();
    let owner = seed_user().await;
    let (bot, key_id) = bot_with_key(&http, &owner, "Stubborn").await;
    let mut ws = Client::connect(&bot).await;

    let db = db().await;
    sqlx::query("UPDATE bot_api_keys SET revoked_at = now() WHERE id = $1")
        .bind(key_id.parse::<i64>().unwrap())
        .execute(&db)
        .await
        .unwrap();
    db.close().await;
    let next_heartbeat = std::time::Duration::from_secs(40);
    assert_eq!(ws.closed_within(next_heartbeat).await, 4003);
}

#[tokio::test]
#[ignore = "needs infra: docker compose up"]
async fn bots_and_keys_are_capped() {
    let http = Http::new();
    let owner = seed_user().await;
    let (bot, key_id) = bot_with_key(&http, &owner, "Capped").await;
    let db = db().await;
    for table_rows in [
        "INSERT INTO bots (id, owner_user_id, name) SELECT $1 + n, $2, 'old api' FROM generate_series(1, 24) n",
        "INSERT INTO bot_api_keys (id, bot_id, name, token_hash) SELECT $1 + n, $1, 'k', decode(md5($1::text || n || $2::text) || md5(n::text), 'hex') FROM generate_series(1, 9) n",
    ] {
        sqlx::query(table_rows)
            .bind(bot.id)
            .bind(owner.id)
            .execute(&db)
            .await
            .unwrap();
    }
    let old_api_user: String = sqlx::query_scalar("SELECT display_name FROM users WHERE id = $1")
        .bind(bot.id + 1)
        .fetch_one(&db)
        .await
        .unwrap();
    assert_eq!(old_api_user, "old api");
    db.close().await;

    let denied = create_bot(&http, &owner, "One more").await;
    assert_eq!(denied.status(), StatusCode::CONFLICT);

    let keys = format!("/bots/{}/keys", bot.id);
    let new_key = || {
        http.post(&owner, &keys)
            .json(&json!({ "name": "extra" }))
            .send()
    };
    assert_eq!(new_key().await.unwrap().status(), StatusCode::CONFLICT);
    let revoked = http.delete(&owner, &format!("{keys}/{key_id}")).send();
    assert_eq!(revoked.await.unwrap().status(), StatusCode::NO_CONTENT);
    assert_eq!(new_key().await.unwrap().status(), StatusCode::CREATED);
}

#[tokio::test]
#[ignore = "needs infra: docker compose up"]
async fn only_the_owner_can_invite_a_bot_and_only_to_a_call() {
    let http = Http::new();
    let (ana, ben) = (seed_user().await, seed_user().await);
    let (bot, _) = bot_with_key(&http, &ana, "Caller").await;
    let mut a = Client::connect(&ana).await;
    let mut b = Client::connect(&ben).await;
    let mut robot = Client::connect(&bot).await;

    let dm = open_dm(&mut a, &ben).await;
    let Payload::CallResult(started) = a
        .request(Payload::CallStart(v1::CallStart {
            conversation_id: dm.id,
        }))
        .await
    else {
        panic!("expected a call");
    };
    let call_id = started.call.unwrap().id;
    let invite = || {
        Payload::CallAddBot(v1::CallAddBot {
            call_id,
            bot_id: bot.id as u64,
        })
    };
    assert_eq!(error_code(&b.request(invite()).await), "not_found");
    assert_eq!(error_code(&a.request(invite()).await), "not_joined");
    assert_eq!(error_code(&robot.request(invite()).await), "not_for_bots");
    let join = Payload::CallJoin(v1::CallJoin {
        call_id,
        sdp_offer: "x".into(),
    });
    assert_eq!(error_code(&robot.request(join).await), "call_not_found");
    let start = Payload::CallStart(v1::CallStart {
        conversation_id: dm.id,
    });
    assert_eq!(error_code(&robot.request(start).await), "not_for_bots");
}
