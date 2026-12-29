use crate::harness::*;
use reqwest::StatusCode;
use serde_json::json;

#[tokio::test]
#[ignore = "needs local Postgres, Scylla, Redis, NATS and MinIO"]
async fn category_order_respects_permissions_and_preserves_channels() {
    let owner = seed_user().await;
    let member = seed_user().await;
    let http = Http::new();
    let created = ok(http
        .post(&owner, "/servers")
        .json(&json!({"name":"Night Shift"})))
    .await;
    let id = created["server"]["id"].as_str().unwrap();
    let general = &created["default_channel"]["id"];
    let base = format!("/servers/{id}");
    let invite = ok(http.post(&owner, &format!("{base}/invite"))).await;
    ok(http.post(&member, "/servers/join").json(&invite)).await;
    let path = format!("{base}/categories");
    let channels = format!("{base}/channels");
    let create = json!({"action":"create","name":"Team"});
    expect_status(
        http.patch(&member, &path).json(&create),
        StatusCode::FORBIDDEN,
    )
    .await;
    ok(http.patch(&owner, &path).json(&create)).await;
    ok(http
        .patch(&owner, &path)
        .json(&json!({"action":"create","name":"Community"})))
    .await;
    let groups = ok(http.get(&owner, &path)).await;
    let team = &groups[0]["id"];
    let community = &groups[1]["id"];
    ok(http
        .patch(&owner, &path)
        .json(&json!({"action":"move_category","id":community,"before":team})))
    .await;
    let reordered = ok(http.get(&member, &path)).await;
    assert_eq!(&reordered[0]["id"], community);
    let clips = ok(http
        .post(&owner, &channels)
        .json(&json!({"name":"clips","category_id":team})))
    .await;
    assert_eq!(&clips["category_id"], team);
    let movement =
        json!({"action":"move_channel","id":general,"category":team,"before":clips["id"]});
    expect_status(
        http.patch(&member, &path).json(&movement),
        StatusCode::FORBIDDEN,
    )
    .await;
    ok(http.patch(&owner, &path).json(&movement)).await;
    let list = ok(http.get(&member, &channels)).await;
    assert_eq!(&list[0]["id"], general);
    assert_eq!(&list[0]["category_id"], team);
    ok(http
        .patch(&owner, &path)
        .json(&json!({"action":"delete","id":team})))
    .await;
    let list = ok(http.get(&member, &channels)).await;
    assert_eq!(list.as_array().unwrap().len(), 2);
    assert!(list[0]["category_id"].is_null() && list[1]["category_id"].is_null());
}

#[tokio::test]
#[ignore = "needs local Postgres, Scylla, Redis, NATS and MinIO"]
async fn unread_mentions_are_private_and_clear_when_read() {
    let owner = seed_user().await;
    let member = seed_user().await;
    let outsider = seed_user().await;
    let http = Http::new();
    let created = ok(http
        .post(&owner, "/servers")
        .json(&json!({"name":"Unread"})))
    .await;
    let id = created["server"]["id"].as_str().unwrap();
    let channel = created["default_channel"]["id"].as_str().unwrap();
    let base = format!("/servers/{id}");
    let invite = ok(http.post(&owner, &format!("{base}/invite"))).await;
    ok(http.post(&member, "/servers/join").json(&invite)).await;
    let mut ws = Client::connect(&owner).await;
    let reply = post_channel(
        &mut ws,
        channel.parse().unwrap(),
        &format!("Hi @{}!", member.username),
    )
    .await;
    let protocol::v1::envelope::Payload::ChannelMessage(message) = reply else {
        panic!("send failed")
    };
    let read = format!("{base}/channels/{channel}/read/{}", message.id);
    for user in [&owner, &outsider] {
        assert_eq!(ok(http.get(user, "/servers/unread")).await, json!([]));
    }
    let rows = ok(http.get(&member, "/servers/unread")).await;
    assert_eq!(rows[0]["mentions"], 1);
    expect_status(http.put(&outsider, &read), StatusCode::NOT_FOUND).await;
    ok(http.put(&member, &read)).await;
    assert_eq!(ok(http.get(&member, "/servers/unread")).await, json!([]));
}
