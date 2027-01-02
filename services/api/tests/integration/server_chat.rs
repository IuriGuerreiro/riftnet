use api::features::attachments::models::{Attachment, Reserved, StorageCaps};
use api::features::attachments::repository::{AttachmentRepo, PgAttachmentRepo};
use protocol::v1::{self, envelope::Payload};
use reqwest::StatusCode;
use serde_json::{Value, json};

use crate::harness::*;

const THUMBS: &str = "👍";

struct Community {
    http: Http,
    owner: TestUser,
    member: TestUser,
    outsider: TestUser,
    base: String,
    channel: u64,
    news: u64,
}

fn id(value: &Value) -> u64 {
    value["id"].as_str().unwrap().parse().unwrap()
}

impl Community {
    async fn new() -> Self {
        let http = Http::new();
        let (owner, member) = (seed_user().await, seed_user().await);
        let created = ok(http.post(&owner, "/servers").json(&json!({"name": "Chat"}))).await;
        let server_id = id(&created["server"]);
        let base = format!("/servers/{server_id}");
        let invite = ok(http.post(&owner, &format!("{base}/invite"))).await;
        ok(http.post(&member, "/servers/join").json(&invite)).await;
        let everyone = [server_id.to_string()];
        let body = json!({
            "name": "news",
            "access": {"view_role_ids": everyone, "post_role_ids": []},
        });
        let news = ok(http.post(&owner, &format!("{base}/channels")).json(&body)).await;
        Self {
            http,
            owner,
            member,
            outsider: seed_user().await,
            base,
            channel: id(&created["default_channel"]),
            news: id(&news),
        }
    }

    async fn upload(&self, user: &TestUser, channel: u64, name: &str, kind: &str) -> u64 {
        let data = b"hello";
        let hash = blake3::hash(data).to_hex().to_string();
        let started = ok(self
            .http
            .post(user, "/attachments")
            .json(&new_file(channel, name, kind)))
        .await;
        let id = id(&started);
        let chunk = self.http.put(user, &format!("/attachments/{id}/chunks/0"));
        ok(chunk.header("x-chunk-blake3", hash).body(data.to_vec())).await;
        ok(self.http.post(user, &format!("/attachments/{id}/complete"))).await;
        id
    }
}

fn new_file(channel: u64, name: &str, kind: &str) -> Value {
    json!({
        "conversation_id": channel.to_string(),
        "filename": name,
        "content_type": kind,
        "size": 5,
        "blake3": blake3::hash(b"hello").to_hex().to_string(),
    })
}

fn message(channel_id: u64, text: &str) -> v1::SendChannelMessage {
    v1::SendChannelMessage {
        channel_id,
        text: text.into(),
        nonce: format!("n-{:x}", rand::random::<u64>()),
        ..Default::default()
    }
}

async fn send(client: &mut Client, request: v1::SendChannelMessage) -> v1::ChannelMessage {
    match client.request(Payload::SendChannelMessage(request)).await {
        Payload::ChannelMessage(message) => message,
        other => panic!("send failed: {other:?}"),
    }
}

async fn history(client: &mut Client, channel_id: u64) -> Vec<v1::ChannelMessage> {
    match read_channel(client, channel_id).await {
        Payload::ChannelHistory(history) => history.messages,
        other => panic!("history failed: {other:?}"),
    }
}

fn edit(channel_id: u64, message_id: u64, text: &str) -> Payload {
    Payload::EditChannelMessage(v1::EditChannelMessage {
        channel_id,
        message_id,
        text: text.into(),
    })
}

fn delete(channel_id: u64, message_id: u64) -> Payload {
    Payload::DeleteChannelMessage(v1::DeleteChannelMessage {
        channel_id,
        message_id,
    })
}

fn react(channel_id: u64, message_id: u64, emoji: &str) -> Payload {
    Payload::AddChannelReaction(v1::AddChannelReaction {
        channel_id,
        message_id,
        emoji: emoji.into(),
    })
}

fn unreact(channel_id: u64, message_id: u64) -> Payload {
    Payload::RemoveChannelReaction(v1::RemoveChannelReaction {
        channel_id,
        message_id,
        emoji: THUMBS.into(),
    })
}

fn reactors(channel_id: u64, message_id: u64) -> Payload {
    Payload::GetChannelReactors(v1::GetChannelReactors {
        channel_id,
        message_id,
        emoji: THUMBS.into(),
    })
}

fn edited(p: &Payload) -> Option<v1::ChannelMessage> {
    match p {
        Payload::ChannelMessageUpdated(u) => u.message.clone(),
        _ => None,
    }
}

fn deleted(p: &Payload) -> Option<u64> {
    match p {
        Payload::ChannelMessageDeleted(d) => Some(d.message_id),
        _ => None,
    }
}

fn reaction(p: &Payload) -> Option<v1::ChannelReactionUpdated> {
    match p {
        Payload::ChannelReactionUpdated(r) => Some(r.clone()),
        _ => None,
    }
}

#[tokio::test]
#[ignore = "needs infra: docker compose up"]
async fn replies_edits_and_deletes_reach_viewers() {
    let c = Community::new().await;
    let mut owner = Client::connect(&c.owner).await;
    let mut member = Client::connect(&c.member).await;
    let mut outsider = Client::connect(&c.outsider).await;

    let question = send(&mut owner, message(c.channel, "question")).await;
    let mut request = message(c.channel, "answer");
    request.reply_to = question.id;
    let answer = send(&mut member, request.clone()).await;
    assert_eq!(answer.reply_to, question.id);
    let pushed = owner
        .push(|p| match p {
            Payload::ChannelMessage(m) if m.id == answer.id => Some(m.clone()),
            _ => None,
        })
        .await;
    assert_eq!(pushed.reply_to, question.id);

    let elsewhere = send(&mut owner, message(c.news, "news")).await;
    let mut wrong = message(c.channel, "cross-channel");
    wrong.reply_to = elsewhere.id;
    let reply = member.request(Payload::SendChannelMessage(wrong)).await;
    assert_eq!(error_code(&reply), "bad_reply");

    let reply = owner.request(edit(c.channel, answer.id, "hacked")).await;
    assert_eq!(error_code(&reply), "not_your_message");
    let reply = owner.request(delete(c.channel, answer.id)).await;
    assert_eq!(error_code(&reply), "not_your_message");
    let reply = member.request(edit(c.channel, answer.id, " ")).await;
    assert_eq!(error_code(&reply), "invalid_message");

    let reply = member.request(edit(c.channel, answer.id, "better")).await;
    assert_eq!(edited(&reply).unwrap().text, "better");
    let push = owner.push(edited).await;
    assert_eq!((push.id, push.text.as_str()), (answer.id, "better"));
    assert_eq!(push.reply_to, question.id);
    assert!(push.edited_at > 0);

    let reply = owner.request(delete(c.channel, question.id)).await;
    assert_eq!(deleted(&reply), Some(question.id));
    assert_eq!(member.push(deleted).await, question.id);
    let again = owner.request(delete(c.channel, question.id)).await;
    assert_eq!(deleted(&again), Some(question.id));
    member.no_push(deleted).await;

    let left = history(&mut member, c.channel).await;
    assert_eq!(left.len(), 1);
    assert_eq!((left[0].id, left[0].reply_to), (answer.id, question.id));
    assert_eq!(
        (left[0].text.as_str(), left[0].edited_at > 0),
        ("better", true)
    );

    member.request(delete(c.channel, answer.id)).await;
    let retry = member.request(Payload::SendChannelMessage(request)).await;
    assert_eq!(error_code(&retry), "message_not_found");
    assert!(history(&mut member, c.channel).await.is_empty());
    outsider.no_push(edited).await;
    outsider.no_push(deleted).await;
}

#[tokio::test]
#[ignore = "needs infra: docker compose up"]
async fn reactions_count_and_push() {
    let c = Community::new().await;
    let mut owner = Client::connect(&c.owner).await;
    let mut member = Client::connect(&c.member).await;
    let m = send(&mut owner, message(c.channel, "react to me")).await;

    member.request(react(c.channel, m.id, THUMBS)).await;
    let push = owner.push(reaction).await;
    assert_eq!((push.count, push.added), (1, true));
    assert_eq!(push.user_id, c.member.id as u64);
    let reply = owner.request(react(c.channel, m.id, THUMBS)).await;
    assert_eq!(reaction(&reply).unwrap().count, 2);
    let same = owner.request(react(c.channel, m.id, THUMBS)).await;
    assert_eq!(reaction(&same).unwrap().count, 2);
    let bad = owner.request(react(c.channel, m.id, "lol")).await;
    assert_eq!(error_code(&bad), "bad_emoji");

    let Payload::Reactors(who) = owner.request(reactors(c.channel, m.id)).await else {
        panic!("expected reactors");
    };
    assert_eq!(who.user_ids.len(), 2);

    member.request(unreact(c.channel, m.id)).await;
    let chips = &history(&mut member, c.channel).await[0].reactions;
    assert_eq!((chips.len(), chips[0].count, chips[0].me), (1, 1, false));
    let chips = &history(&mut owner, c.channel).await[0].reactions;
    assert!(chips[0].me);

    owner.request(delete(c.channel, m.id)).await;
    let gone = member.request(react(c.channel, m.id, THUMBS)).await;
    assert_eq!(error_code(&gone), "message_not_found");
}

#[tokio::test]
#[ignore = "needs infra: docker compose up"]
async fn channel_access_covers_every_message_action() {
    let c = Community::new().await;
    let mut owner = Client::connect(&c.owner).await;
    let mut member = Client::connect(&c.member).await;
    let mut outsider = Client::connect(&c.outsider).await;
    let m = send(&mut owner, message(c.news, "announcement")).await;

    for request in [
        edit(c.news, m.id, "x"),
        delete(c.news, m.id),
        react(c.news, m.id, THUMBS),
        unreact(c.news, m.id),
        reactors(c.news, m.id),
    ] {
        let reply = outsider.request(request).await;
        assert_eq!(error_code(&reply), "channel_not_found");
    }
    for request in [edit(c.news, m.id, "x"), react(c.news, m.id, THUMBS)] {
        let reply = member.request(request).await;
        assert_eq!(error_code(&reply), "channel_read_only");
    }
    let reply = member.request(delete(c.news, m.id)).await;
    assert_eq!(error_code(&reply), "not_your_message");
    let reply = owner.request(edit(c.channel, m.id, "x")).await;
    assert_eq!(error_code(&reply), "message_not_found");

    let start = |user| c.http.post(user, "/attachments");
    let file = new_file(c.news, "a.txt", "text/plain");
    denied(
        start(&c.member).json(&file),
        StatusCode::FORBIDDEN,
        "channel_read_only",
    )
    .await;
    expect_status(start(&c.outsider).json(&file), StatusCode::NOT_FOUND).await;
}

#[tokio::test]
#[ignore = "needs infra: docker compose up"]
async fn parallel_uploads_cannot_pass_the_storage_caps() {
    let c = Community::new().await;
    let mut file = new_file(c.channel, "a.bin", "text/plain");
    file["size"] = json!(300_000);
    let start = || async {
        let request = c.http.post(&c.owner, "/attachments").json(&file);
        let response = request.send().await.unwrap();
        (
            response.status(),
            response.json::<Value>().await.unwrap()["code"].clone(),
        )
    };
    let replies = futures::future::join_all((0..8).map(|_| start())).await;
    let (saved, refused): (Vec<_>, Vec<_>) = replies
        .into_iter()
        .partition(|(status, _)| *status == StatusCode::CREATED);
    assert_eq!((saved.len(), refused.len()), (3, 5));
    let full = (StatusCode::CONFLICT, json!("user_storage_full"));
    assert!(refused.iter().all(|reply| *reply == full));

    let pool = sqlx::PgPool::connect(&server().database_url).await.unwrap();
    let sql = "SELECT * FROM attachments WHERE uploader_id = $1 LIMIT 1";
    let row: Attachment = sqlx::query_as(sql)
        .bind(c.owner.id)
        .fetch_one(&pool)
        .await
        .unwrap();
    let caps = StorageCaps {
        per_user: i64::MAX,
        total: 900_000,
    };
    let repo = PgAttachmentRepo::new(pool.clone());
    let refused = repo.insert(&row, caps).await.unwrap();
    assert_eq!(refused, Reserved::StorageFull);

    sqlx::query("UPDATE attachments SET expires_at = now() WHERE id = $1")
        .bind(row.id)
        .execute(&pool)
        .await
        .unwrap();
    assert_eq!(start().await.0, StatusCode::CREATED);
}

#[tokio::test]
#[ignore = "needs infra: docker compose up"]
async fn attachments_follow_channel_membership() {
    let c = Community::new().await;
    let mut owner = Client::connect(&c.owner).await;
    let mut member = Client::connect(&c.member).await;
    let photo = c.upload(&c.owner, c.channel, "cat.png", "image/png").await;
    let doc = c.upload(&c.owner, c.channel, "a.txt", "text/plain").await;

    let mut stolen = message(c.channel, "not mine");
    stolen.attachment_ids = vec![photo];
    let reply = member.request(Payload::SendChannelMessage(stolen)).await;
    assert_eq!(error_code(&reply), "bad_attachment");

    let mut request = message(c.channel, "");
    request.attachment_ids = vec![photo, doc];
    let sent = send(&mut owner, request).await;
    let pushed = member
        .push(|p| match p {
            Payload::ChannelMessage(m) if m.id == sent.id => Some(m.clone()),
            _ => None,
        })
        .await;
    let stored = history(&mut member, c.channel).await.remove(0);
    for m in [&pushed, &stored] {
        let files: Vec<_> = m.attachments.iter().map(|a| a.id).collect();
        assert_eq!(files, [photo, doc]);
        assert!(!m.attachments[0].preview_url.is_empty());
        assert!(m.attachments[1].preview_url.is_empty());
    }

    let link = |id: u64| format!("/attachments/{id}");
    let preview = format!("/attachments/{photo}/preview");
    let download = ok(c.http.get(&c.member, &link(doc))).await;
    let url = download["url"].as_str().unwrap();
    let bytes = reqwest::get(url).await.unwrap().bytes().await.unwrap();
    assert_eq!(&bytes[..], b"hello");
    ok(c.http.get(&c.member, &preview)).await;
    let bytes = reqwest::get(&stored.attachments[0].preview_url)
        .await
        .unwrap();
    assert_eq!(&bytes.bytes().await.unwrap()[..], b"hello");
    expect_status(c.http.get(&c.outsider, &link(doc)), StatusCode::NOT_FOUND).await;

    ok(c.http.post(&c.member, &format!("{}/leave", c.base))).await;
    expect_status(c.http.get(&c.member, &link(doc)), StatusCode::NOT_FOUND).await;
    expect_status(c.http.get(&c.member, &preview), StatusCode::NOT_FOUND).await;

    owner.request(delete(c.channel, sent.id)).await;
    expect_status(c.http.get(&c.owner, &link(doc)), StatusCode::NOT_FOUND).await;
}
