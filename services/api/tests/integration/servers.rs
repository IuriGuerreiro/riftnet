use protocol::v1::{self, envelope::Payload};
use reqwest::StatusCode;
use serde_json::{Value, json};

use crate::harness::*;

async fn channel_send(client: &mut Client, channel_id: u64, text: &str) -> v1::ChannelMessage {
    match post_channel(client, channel_id, text).await {
        Payload::ChannelMessage(message) => message,
        other => panic!("expected channel ack, got {other:?}"),
    }
}

fn removal(server_id: u64) -> impl Fn(&Payload) -> Option<()> {
    move |payload| match payload {
        Payload::ServerRemoved(event) if event.server_id == server_id => Some(()),
        _ => None,
    }
}

async fn denied_channel(client: &mut Client, channel_id: u64) {
    let history = read_channel(client, channel_id).await;
    assert_eq!(error_code(&history), "channel_not_found");
    let send = post_channel(client, channel_id, "denied").await;
    assert_eq!(error_code(&send), "channel_not_found");
}

#[tokio::test]
#[ignore = "needs local Postgres, Scylla, Redis, NATS and MinIO"]
async fn bans_and_leave_revoke_open_connections() {
    let owner = seed_user().await;
    let member = seed_user().await;
    let outsider = seed_user().await;
    let http = Http::new();
    let created = ok(http
        .post(&owner, "/servers")
        .json(&json!({"name":"Membership test"})))
    .await;
    let server_id = created["server"]["id"]
        .as_str()
        .unwrap()
        .parse::<u64>()
        .unwrap();
    let channel_id = created["default_channel"]["id"]
        .as_str()
        .unwrap()
        .parse::<u64>()
        .unwrap();
    let base = format!("/servers/{server_id}");
    let invite = ok(http.post(&owner, &format!("{base}/invite"))).await;
    let join = json!({"token":invite["token"]});
    ok(http.post(&member, "/servers/join").json(&join)).await;

    let mut owner_ws = Client::connect(&owner).await;
    let mut member_ws = Client::connect(&member).await;
    let mut member_other_ws = Client::connect(&member).await;
    let mut outsider_ws = Client::connect(&outsider).await;

    denied_channel(&mut outsider_ws, channel_id).await;
    expect_status(
        http.get(&outsider, &format!("{base}/channels")),
        StatusCode::NOT_FOUND,
    )
    .await;
    expect_status(
        http.get(&outsider, &format!("{base}/members")),
        StatusCode::NOT_FOUND,
    )
    .await;
    expect_status(
        http.post(&member, &format!("{base}/bans/{}", owner.id)),
        StatusCode::FORBIDDEN,
    )
    .await;
    expect_status(
        http.post(&outsider, &format!("{base}/bans/{}", member.id)),
        StatusCode::NOT_FOUND,
    )
    .await;
    expect_status(
        http.post(&owner, &format!("{base}/bans/{}", owner.id)),
        StatusCode::CONFLICT,
    )
    .await;
    let blocked = http
        .post(&owner, &format!("{base}/leave"))
        .send()
        .await
        .unwrap();
    assert_eq!(blocked.status(), 409);
    assert_eq!(
        blocked.json::<Value>().await.unwrap()["code"],
        "owner_cannot_leave"
    );

    channel_send(&mut owner_ws, channel_id, "before removal").await;
    assert_eq!(member_ws.push(text_in(channel_id)).await, "before removal");
    assert_eq!(
        member_other_ws.push(text_in(channel_id)).await,
        "before removal"
    );
    outsider_ws.no_push(text_in(channel_id)).await;
    ok(http.post(&owner, &format!("{base}/bans/{}", member.id))).await;
    member_ws.push(removal(server_id)).await;
    member_other_ws.push(removal(server_id)).await;

    channel_send(&mut owner_ws, channel_id, "after removal").await;
    member_ws.no_push(text_in(channel_id)).await;
    member_other_ws.no_push(text_in(channel_id)).await;
    denied_channel(&mut member_ws, channel_id).await;
    denied_channel(&mut member_other_ws, channel_id).await;
    expect_status(
        http.get(&member, &format!("{base}/channels")),
        StatusCode::NOT_FOUND,
    )
    .await;
    let servers = ok(http.get(&member, "/servers")).await;
    assert!(servers.as_array().unwrap().is_empty());

    let banned = http
        .post(&member, "/servers/join")
        .json(&join)
        .send()
        .await
        .unwrap();
    assert_eq!(banned.status(), 409);
    assert_eq!(
        banned.json::<Value>().await.unwrap()["code"],
        "server_banned"
    );
    expect_status(
        http.get(&member, &format!("{base}/bans")),
        StatusCode::NOT_FOUND,
    )
    .await;
    expect_status(
        http.delete(&outsider, &format!("{base}/bans/{}", member.id)),
        StatusCode::NOT_FOUND,
    )
    .await;
    let bans = ok(http.get(&owner, &format!("{base}/bans"))).await;
    assert_eq!(bans["members"][0]["id"], member.id.to_string());
    ok(http.delete(&owner, &format!("{base}/bans/{}", member.id))).await;
    expect_status(
        http.get(&member, &format!("{base}/channels")),
        StatusCode::NOT_FOUND,
    )
    .await;
    ok(http.post(&member, "/servers/join").json(&join)).await;
    channel_send(&mut owner_ws, channel_id, "rejoined").await;
    assert_eq!(member_ws.push(text_in(channel_id)).await, "rejoined");
    assert_eq!(member_other_ws.push(text_in(channel_id)).await, "rejoined");
    ok(http.post(&member, &format!("{base}/leave"))).await;
    member_ws.push(removal(server_id)).await;
    member_other_ws.push(removal(server_id)).await;
    channel_send(&mut owner_ws, channel_id, "after leaving").await;
    member_ws.no_push(text_in(channel_id)).await;
    denied_channel(&mut member_ws, channel_id).await;

    ok(http.post(&member, "/servers/join").json(&join)).await;
    ok(http.delete(&owner, &format!("{base}/invite"))).await;
    ok(http.post(&member, &format!("{base}/leave"))).await;
    let revoked = http
        .post(&member, "/servers/join")
        .json(&join)
        .send()
        .await
        .unwrap();
    assert_eq!(revoked.status(), 400);
    assert_eq!(
        revoked.json::<Value>().await.unwrap()["code"],
        "invalid_invite"
    );

    let dm = open_dm(&mut owner_ws, &outsider).await;
    assert_eq!(
        send_text(&mut owner_ws, dm.id, "DM still works")
            .await
            .conversation_id,
        dm.id
    );
    owner_ws.close().await;
    member_ws.close().await;
    member_other_ws.close().await;
    outsider_ws.close().await;
}

#[tokio::test]
#[ignore = "needs local Postgres, Scylla, Redis, NATS and MinIO"]
async fn nickname_and_profile_extras_show_inside_the_server() {
    let (owner, member) = (seed_user().await, seed_user().await);
    let outsider = seed_user().await;
    let http = Http::new();
    let created = ok(http
        .post(&owner, "/servers")
        .json(&json!({"name": "Names"})))
    .await;
    let id = |value: &Value| value["id"].as_str().unwrap().parse::<u64>().unwrap();
    let (server_id, channel_id) = (id(&created["server"]), id(&created["default_channel"]));
    let base = format!("/servers/{server_id}");
    let invite = ok(http.post(&owner, &format!("{base}/invite"))).await;
    ok(http.post(&member, "/servers/join").json(&invite)).await;

    let profile = ok(http.patch(&member, "/me").json(&json!({
        "display_name": "Display",
        "name_color": "#FF8800",
        "status_emoji": "🎮",
        "links": ["https://Example.com/me"],
    })))
    .await;
    assert_eq!(profile["name_color"], "#ff8800");
    assert_eq!(profile["status_emoji"], "🎮");
    assert_eq!(profile["links"], json!(["https://example.com/me"]));
    let kept = ok(http
        .patch(&member, "/me")
        .json(&json!({"status_emoji": ""})))
    .await;
    assert_eq!(kept["status_emoji"], Value::Null);
    assert_eq!(kept["links"], json!(["https://example.com/me"]));

    let path = format!("{base}/members/me/nickname");
    let nickname =
        |user: &TestUser, name: &str| http.put(user, &path).json(&json!({"nickname": name}));
    expect_status(nickname(&outsider, "Nope"), StatusCode::NOT_FOUND).await;
    expect_status(nickname(&member, &"a".repeat(33)), StatusCode::BAD_REQUEST).await;

    let mut owner_ws = Client::connect(&owner).await;
    let mut member_ws = Client::connect(&member).await;
    let row = async || {
        let page = ok(http.get(&owner, &format!("{base}/members"))).await;
        let members = page["members"].as_array().unwrap().clone();
        members
            .into_iter()
            .find(|m| id(m) == member.id as u64)
            .unwrap()
    };
    expect_status(nickname(&member, "  Nick  "), StatusCode::NO_CONTENT).await;
    owner_ws
        .push(|payload| match payload {
            Payload::ServerUpdated(event) if event.server_id == server_id => Some(()),
            _ => None,
        })
        .await;
    let shown = row().await;
    assert_eq!(shown["name"], "Nick");
    assert_eq!(shown["nickname"], "Nick");
    assert_eq!(shown["name_color"], 0xff8800);
    let servers = ok(http.get(&member, "/servers")).await;
    assert_eq!(servers[0]["nickname"], "Nick");
    let sent = channel_send(&mut member_ws, channel_id, "hi").await;
    assert_eq!(sent.author_name, "Nick");

    expect_status(nickname(&member, ""), StatusCode::NO_CONTENT).await;
    let shown = row().await;
    assert_eq!(shown["name"], "Display");
    assert_eq!(shown["nickname"], Value::Null);
    match read_channel(&mut owner_ws, channel_id).await {
        Payload::ChannelHistory(history) => assert_eq!(history.messages[0].author_name, "Display"),
        other => panic!("expected history, got {other:?}"),
    }
}
