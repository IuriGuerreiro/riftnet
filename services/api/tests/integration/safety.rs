use protocol::v1::{self, FriendState, envelope::Payload};
use reqwest::StatusCode;
use serde_json::{Value, json};

use crate::harness::*;

fn block_update(other: &TestUser) -> impl FnMut(&Payload) -> Option<bool> {
    let other_id = other.id as u64;
    move |p| match p {
        Payload::BlockUpdated(v1::BlockUpdated {
            user: Some(u),
            blocked,
        }) if u.id == other_id => Some(*blocked),
        _ => None,
    }
}

fn friend_update(other: &TestUser) -> impl FnMut(&Payload) -> Option<FriendState> {
    let other_id = other.id as u64;
    move |p| match p {
        Payload::FriendUpdated(v1::FriendUpdated {
            user: Some(u),
            state,
        }) if u.id == other_id => FriendState::try_from(*state).ok(),
        _ => None,
    }
}

fn send(conversation_id: u64, nonce: &str) -> Payload {
    Payload::SendMessage(v1::SendMessage {
        conversation_id,
        content: b"hello".to_vec(),
        nonce: nonce.into(),
        attachment_ids: vec![],
        reply_to: 0,
    })
}

async fn code_of(res: reqwest::Response) -> String {
    let body: Value = res.json().await.expect("json");
    body["code"].as_str().unwrap_or_default().to_string()
}

#[tokio::test]
#[ignore = "needs infra: docker compose up"]
async fn block_ends_friendship_and_stops_dms_both_ways() {
    let http = Http::new();
    let (a, b) = (seed_user().await, seed_user().await);
    let mut alice = Client::connect(&a).await;
    let mut bob = Client::connect(&b).await;
    let dm = open_dm(&mut alice, &b).await;

    http.post(&a, "/friends/requests")
        .json(&json!({ "username": b.username }))
        .send()
        .await
        .expect("http");
    alice.push(friend_update(&b)).await;
    bob.push(friend_update(&a)).await;

    let res = http
        .put(&b, &format!("/blocks/{}", a.id))
        .send()
        .await
        .expect("http");
    assert_eq!(res.status(), StatusCode::OK);
    assert!(bob.push(block_update(&a)).await);
    assert_eq!(alice.push(friend_update(&b)).await, FriendState::None);
    alice.no_push(block_update(&b)).await;

    for (client, nonce) in [(&mut alice, "a1"), (&mut bob, "b1")] {
        let reply = client.request(send(dm.id, nonce)).await;
        assert_eq!(error_code(&reply), "cannot_message");
    }
    let reply = alice
        .request(Payload::OpenDm(v1::OpenDm {
            username: b.username.clone(),
        }))
        .await;
    assert_eq!(error_code(&reply), "cannot_message");

    let res = http
        .post(&a, "/friends/requests")
        .json(&json!({ "username": b.username }))
        .send()
        .await
        .expect("http");
    assert_eq!(code_of(res).await, "friend_request_failed");

    let list: Value = http
        .get(&b, "/blocks")
        .send()
        .await
        .expect("http")
        .json()
        .await
        .expect("json");
    assert_eq!(list[0]["user"]["id"], a.id.to_string());
    let theirs: Value = http
        .get(&a, "/blocks")
        .send()
        .await
        .expect("http")
        .json()
        .await
        .expect("json");
    assert_eq!(theirs, json!([]));

    let res = http
        .delete(&b, &format!("/blocks/{}", a.id))
        .send()
        .await
        .expect("http");
    assert_eq!(res.status(), StatusCode::NO_CONTENT);
    assert!(!bob.push(block_update(&a)).await);
    let reply = alice.request(send(dm.id, "a2")).await;
    assert!(matches!(reply, Payload::MessageAck(_)), "{reply:?}");
}

#[tokio::test]
#[ignore = "needs infra: docker compose up"]
async fn report_checks_the_message_and_can_also_block() {
    let http = Http::new();
    let (a, b, e) = (seed_user().await, seed_user().await, seed_user().await);
    let mut alice = Client::connect(&a).await;
    let mut bob = Client::connect(&b).await;
    let dm = open_dm(&mut alice, &b).await;
    let message = send_text(&mut alice, dm.id, "rude").await;

    let report = |who: &TestUser, about: &TestUser, block: bool| {
        http.post(who, "/reports").json(&json!({
            "user_id": about.id.to_string(),
            "reason": "harassment",
            "note": "  rude words  ",
            "conversation_id": dm.id.to_string(),
            "message_id": message.id.to_string(),
            "block": block,
        }))
    };

    // Eve can't see the DM, and Alice can't pin her own message on Bob.
    let res = report(&e, &a, false).send().await.expect("http");
    assert_eq!(code_of(res).await, "message_not_found");
    let res = report(&a, &b, false).send().await.expect("http");
    assert_eq!(code_of(res).await, "message_not_found");

    let res = http
        .post(&b, "/reports")
        .json(&json!({ "user_id": a.id.to_string(), "reason": "nope" }))
        .send()
        .await
        .expect("http");
    assert_eq!(code_of(res).await, "bad_reason");

    let res = report(&b, &a, true).send().await.expect("http");
    assert_eq!(res.status(), StatusCode::NO_CONTENT);
    assert!(bob.push(block_update(&a)).await);
    let reply = alice.request(send(dm.id, "after-report")).await;
    assert_eq!(error_code(&reply), "cannot_message");
}
