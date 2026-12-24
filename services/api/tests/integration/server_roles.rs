use protocol::v1::{self, envelope::Payload};
use reqwest::{RequestBuilder, StatusCode};
use serde_json::{Value, json};

use crate::harness::*;

async fn ok(request: RequestBuilder) -> Value {
    let response = request.send().await.unwrap();
    let status = response.status();
    let text = response.text().await.unwrap();
    assert!(status.is_success(), "{status}: {text}");
    serde_json::from_str(&text).unwrap_or(Value::Null)
}

async fn denied(request: RequestBuilder, status: StatusCode, code: &str) {
    let response = request.send().await.unwrap();
    let actual = response.status();
    let body: Value = response.json().await.unwrap();
    assert_eq!((actual, body["code"].as_str().unwrap()), (status, code));
}

fn id(value: &Value) -> String {
    value["id"].as_str().unwrap().to_owned()
}

fn names(list: &Value) -> Vec<&str> {
    let list = list.as_array().unwrap();
    list.iter().map(|v| v["name"].as_str().unwrap()).collect()
}

struct Community {
    http: Http,
    owner: TestUser,
    base: String,
    server_id: u64,
    invite: Value,
}

impl Community {
    async fn new() -> Self {
        let http = Http::new();
        let owner = seed_user().await;
        let created = ok(http
            .post(&owner, "/servers")
            .json(&json!({"name": "Roles"})))
        .await;
        let server_id = id(&created["server"]);
        let base = format!("/servers/{server_id}");
        let invite = ok(http.post(&owner, &format!("{base}/invite"))).await;
        Self {
            http,
            owner,
            base,
            server_id: server_id.parse().unwrap(),
            invite,
        }
    }

    async fn member(&self) -> TestUser {
        let user = seed_user().await;
        ok(self.http.post(&user, "/servers/join").json(&self.invite)).await;
        user
    }

    fn path(&self, rest: &str) -> String {
        format!("{}{rest}", self.base)
    }

    async fn role(&self, name: &str, permissions: &[&str]) -> String {
        let body = json!({"name": name, "color": 0x00ff_8800, "permissions": permissions});
        let role = ok(self
            .http
            .post(&self.owner, &self.path("/roles"))
            .json(&body))
        .await;
        id(&role)
    }

    fn assign(&self, actor: &TestUser, user: &TestUser, role: &str) -> RequestBuilder {
        let path = self.path(&format!("/members/{}/roles/{role}", user.id));
        self.http.put(actor, &path)
    }

    async fn admin_role(&self) -> String {
        let roles = ok(self.http.get(&self.owner, &self.path("/roles"))).await;
        let roles = roles.as_array().unwrap();
        id(roles.iter().find(|r| r["kind"] == "admin").unwrap())
    }

    async fn channel(&self, name: &str, view: &[&str], post: &[&str]) -> u64 {
        let body = json!({
            "name": name,
            "access": {"view_role_ids": view, "post_role_ids": post},
        });
        let channel = ok(self
            .http
            .post(&self.owner, &self.path("/channels"))
            .json(&body))
        .await;
        id(&channel).parse().unwrap()
    }

    async fn channel_names(&self, user: &TestUser) -> Vec<String> {
        let channels = ok(self.http.get(user, &self.path("/channels"))).await;
        names(&channels).into_iter().map(Into::into).collect()
    }
}

async fn post(client: &mut Client, channel_id: u64, text: &str) -> Payload {
    client
        .request(Payload::SendChannelMessage(v1::SendChannelMessage {
            channel_id,
            text: text.into(),
            nonce: text.into(),
        }))
        .await
}

async fn read(client: &mut Client, channel_id: u64) -> Payload {
    client
        .request(Payload::GetChannelHistory(v1::GetChannelHistory {
            channel_id,
            before_id: 0,
        }))
        .await
}

fn text_in(channel_id: u64) -> impl Fn(&Payload) -> Option<String> {
    move |payload| match payload {
        Payload::ChannelMessage(m) if m.channel_id == channel_id => Some(m.text.clone()),
        _ => None,
    }
}

fn updated(server_id: u64) -> impl Fn(&Payload) -> Option<()> {
    move |payload| match payload {
        Payload::ServerUpdated(event) if event.server_id == server_id => Some(()),
        _ => None,
    }
}

#[tokio::test]
#[ignore = "needs local Postgres, Scylla, Redis, NATS and MinIO"]
async fn channel_access_follows_roles() {
    let server = Community::new().await;
    let (http, owner) = (&server.http, &server.owner);
    let everyone = server.server_id.to_string();
    let raider = server.role("Raider", &[]).await;
    let member = server.member().await;
    let admin = server.member().await;
    ok(server.assign(owner, &admin, &server.admin_role().await)).await;

    let raids = server.channel("raids", &[&raider], &[&raider]).await;
    let news = server.channel("news", &[&everyone], &[&raider]).await;
    let staff = server.channel("staff", &[], &[]).await;

    let all = ["general", "raids", "news", "staff"];
    assert_eq!(server.channel_names(owner).await, all);
    assert_eq!(server.channel_names(&admin).await, all);
    assert_eq!(server.channel_names(&member).await, ["general", "news"]);

    let mut owner_ws = Client::connect(owner).await;
    let mut member_ws = Client::connect(&member).await;
    let mut admin_ws = Client::connect(&admin).await;

    post(&mut owner_ws, raids, "secret").await;
    post(&mut owner_ws, staff, "staff only").await;
    post(&mut owner_ws, news, "hello").await;
    assert_eq!(admin_ws.push(text_in(raids)).await, "secret");
    assert_eq!(admin_ws.push(text_in(staff)).await, "staff only");
    assert_eq!(member_ws.push(text_in(news)).await, "hello");
    member_ws.no_push(text_in(raids)).await;
    member_ws.no_push(text_in(staff)).await;
    for hidden in [raids, staff, 1] {
        assert_eq!(
            error_code(&read(&mut member_ws, hidden).await),
            "channel_not_found"
        );
        assert_eq!(
            error_code(&post(&mut member_ws, hidden, "no").await),
            "channel_not_found"
        );
    }
    let Payload::ChannelHistory(history) = read(&mut member_ws, news).await else {
        panic!("members can read #news");
    };
    assert_eq!(history.messages[0].text, "hello");
    assert_eq!(
        error_code(&post(&mut member_ws, news, "no").await),
        "channel_read_only"
    );

    ok(server.assign(owner, &member, &raider)).await;
    member_ws.push(updated(server.server_id)).await;
    assert_eq!(
        server.channel_names(&member).await,
        ["general", "raids", "news"]
    );
    post(&mut owner_ws, raids, "welcome").await;
    assert_eq!(member_ws.push(text_in(raids)).await, "welcome");
    assert!(matches!(
        post(&mut member_ws, news, "now I can").await,
        Payload::ChannelMessage(_)
    ));

    ok(http.delete(owner, &server.path(&format!("/roles/{raider}")))).await;
    assert_eq!(server.channel_names(&member).await, ["general", "news"]);
    post(&mut owner_ws, raids, "gone").await;
    member_ws.no_push(text_in(raids)).await;

    let path = server.path(&format!("/channels/{raids}"));
    let rename = json!({"name": "raid-night"});
    let renamed = ok(http.patch(owner, &path).json(&rename)).await;
    assert_eq!(renamed["view_role_ids"], json!([]));
    let open = json!({
        "name": "raid-night",
        "access": {"view_role_ids": [], "post_role_ids": [everyone]},
    });
    let opened = ok(http.patch(owner, &path).json(&open)).await;
    assert_eq!(opened["view_role_ids"], json!([everyone]));
    assert_eq!(
        server.channel_names(&member).await,
        ["general", "raid-night", "news"]
    );
    ok(http.delete(owner, &path)).await;
    assert_eq!(
        error_code(&read(&mut owner_ws, raids).await),
        "channel_not_found"
    );

    for client in [owner_ws, member_ws, admin_ws] {
        client.close().await;
    }
}

#[tokio::test]
#[ignore = "needs local Postgres, Scylla, Redis, NATS and MinIO"]
async fn roles_never_grant_more_than_the_actor_has() {
    const FORBIDDEN: StatusCode = StatusCode::FORBIDDEN;
    const CONFLICT: StatusCode = StatusCode::CONFLICT;
    let server = Community::new().await;
    let (http, owner) = (&server.http, &server.owner);
    let admin_role = server.admin_role().await;
    let lead_role = server.role("Lead", &["manage_roles", "kick"]).await;
    let banner_role = server.role("Banner", &["ban"]).await;
    let helper_role = server.role("Helper", &[]).await;
    let order = json!({"role_ids": [lead_role, banner_role, helper_role]});
    let roles = ok(http.put(owner, &server.path("/roles/order")).json(&order)).await;
    assert_eq!(
        names(&roles),
        ["Admin", "Lead", "Banner", "Helper", "Everyone"]
    );

    let admin = server.member().await;
    let other_admin = server.member().await;
    let lead = server.member().await;
    let member = server.member().await;
    let outsider = seed_user().await;
    ok(server.assign(owner, &admin, &admin_role)).await;
    ok(server.assign(owner, &other_admin, &admin_role)).await;
    ok(server.assign(&admin, &lead, &lead_role)).await;

    denied(
        server.assign(&member, &member, &helper_role),
        FORBIDDEN,
        "missing_permission",
    )
    .await;
    denied(
        server.assign(&outsider, &outsider, &helper_role),
        StatusCode::NOT_FOUND,
        "not_found",
    )
    .await;
    denied(
        http.get(&outsider, &server.path("/roles")),
        StatusCode::NOT_FOUND,
        "not_found",
    )
    .await;
    denied(
        server.assign(&lead, &lead, &helper_role),
        FORBIDDEN,
        "member_above_you",
    )
    .await;
    denied(
        server.assign(&lead, &member, &lead_role),
        FORBIDDEN,
        "role_above_you",
    )
    .await;
    denied(
        server.assign(&lead, &member, &banner_role),
        FORBIDDEN,
        "permission_not_yours",
    )
    .await;
    denied(
        server.assign(&admin, &member, &admin_role),
        FORBIDDEN,
        "role_above_you",
    )
    .await;
    denied(
        server.assign(owner, &outsider, &helper_role),
        StatusCode::NOT_FOUND,
        "member_not_found",
    )
    .await;
    ok(server.assign(&lead, &member, &helper_role)).await;
    ok(server.assign(&lead, &member, &helper_role)).await;

    ok(server.assign(owner, &member, &banner_role)).await;
    let banner = format!("/roles/{banner_role}");
    let held = format!("/members/{}{banner}", member.id);
    for path in [&held, &banner] {
        denied(
            http.delete(&lead, &server.path(path)),
            FORBIDDEN,
            "permission_not_yours",
        )
        .await;
    }
    ok(http.delete(&admin, &server.path(&held))).await;

    let helper = server.path(&format!("/roles/{helper_role}"));
    denied(
        http.patch(&lead, &helper)
            .json(&json!({"permissions": ["ban"]})),
        FORBIDDEN,
        "permission_not_yours",
    )
    .await;
    denied(
        http.patch(&lead, &server.path(&format!("/roles/{banner_role}")))
            .json(&json!({"permissions": []})),
        FORBIDDEN,
        "permission_not_yours",
    )
    .await;
    denied(
        http.patch(&lead, &server.path(&format!("/roles/{lead_role}")))
            .json(&json!({"name": "Boss"})),
        FORBIDDEN,
        "role_above_you",
    )
    .await;
    let edited = ok(http
        .patch(&lead, &helper)
        .json(&json!({"name": " Guide ", "permissions": ["kick"]})))
    .await;
    assert_eq!(edited["name"], "Guide");
    assert_eq!(edited["color"], 0x00ff_8800);
    denied(
        http.post(&lead, &server.path("/roles"))
            .json(&json!({"name": "Sneaky", "permissions": ["manage_server"]})),
        FORBIDDEN,
        "permission_not_yours",
    )
    .await;
    let climb = json!({"role_ids": [banner_role, lead_role, helper_role]});
    denied(
        http.put(&lead, &server.path("/roles/order")).json(&climb),
        FORBIDDEN,
        "role_above_you",
    )
    .await;
    denied(
        http.put(owner, &server.path("/roles/order"))
            .json(&json!({"role_ids": [lead_role, lead_role, helper_role]})),
        CONFLICT,
        "roles_changed",
    )
    .await;
    for built_in in [&admin_role, &server.server_id.to_string()] {
        denied(
            http.delete(owner, &server.path(&format!("/roles/{built_in}"))),
            CONFLICT,
            "built_in_role",
        )
        .await;
    }

    let kick = |actor: &TestUser, user: &TestUser| {
        http.delete(actor, &server.path(&format!("/members/{}", user.id)))
    };
    let ban = |actor: &TestUser, user: &TestUser| {
        http.post(actor, &server.path(&format!("/bans/{}", user.id)))
    };
    denied(kick(&admin, owner), FORBIDDEN, "member_above_you").await;
    denied(ban(&admin, owner), CONFLICT, "owner_cannot_be_banned").await;
    denied(kick(&admin, &other_admin), FORBIDDEN, "member_above_you").await;
    denied(ban(&admin, &other_admin), FORBIDDEN, "member_above_you").await;
    denied(kick(&lead, &admin), FORBIDDEN, "member_above_you").await;
    denied(ban(&lead, &member), FORBIDDEN, "missing_permission").await;
    denied(
        http.patch(&lead, &server.base).json(&json!({"name": "x"})),
        FORBIDDEN,
        "missing_permission",
    )
    .await;

    let mut member_ws = Client::connect(&member).await;
    ok(kick(&lead, &member)).await;
    member_ws
        .push(|payload| matches!(payload, Payload::ServerRemoved(_)).then_some(()))
        .await;
    member_ws.close().await;
    ok(http.post(&member, "/servers/join").json(&server.invite)).await;
    let members = ok(http.get(owner, &server.path("/members"))).await;
    let member_id = member.id.to_string();
    let rejoined = members["members"].as_array().unwrap();
    let rejoined = rejoined
        .iter()
        .find(|m| m["id"] == member_id.as_str())
        .unwrap();
    assert_eq!(rejoined["role_ids"], json!([]));

    ok(http
        .patch(&admin, &server.base)
        .json(&json!({"name": "Renamed"})))
    .await;
    let mine = ok(http.get(&lead, "/servers")).await;
    assert_eq!(mine[0]["name"], "Renamed");
    assert_eq!(mine[0]["permissions"], json!(["manage_roles", "kick"]));
}

#[tokio::test]
#[ignore = "needs local Postgres, Scylla, Redis, NATS and MinIO"]
async fn channel_managers_stay_inside_their_own_access() {
    let server = Community::new().await;
    let (http, owner) = (&server.http, &server.owner);
    let builder_role = server.role("Builder", &["manage_channels"]).await;
    let builder = server.member().await;
    ok(server.assign(owner, &builder, &builder_role)).await;
    let staff = server.channel("staff", &[], &[]).await;
    let staff = server.path(&format!("/channels/{staff}"));
    denied(
        http.patch(&builder, &staff).json(&json!({"name": "mine"})),
        StatusCode::NOT_FOUND,
        "channel_not_found",
    )
    .await;
    denied(
        http.delete(&builder, &staff),
        StatusCode::NOT_FOUND,
        "channel_not_found",
    )
    .await;
    let channels = server.path("/channels");
    denied(
        http.post(&builder, &channels)
            .json(&json!({"name": "locked", "access": {"view_role_ids": [], "post_role_ids": []}})),
        StatusCode::CONFLICT,
        "channel_access_lost",
    )
    .await;
    denied(
        http.post(&builder, &channels)
            .json(&json!({"name": "odd", "access": {"view_role_ids": ["1"], "post_role_ids": []}})),
        StatusCode::BAD_REQUEST,
        "invalid_role",
    )
    .await;
    let access = json!({"view_role_ids": [builder_role], "post_role_ids": [builder_role]});
    ok(http
        .post(&builder, &channels)
        .json(&json!({"name": "workshop", "access": access})))
    .await;
    assert_eq!(
        server.channel_names(owner).await,
        ["general", "staff", "workshop"]
    );

    let everyone = server.path(&format!("/roles/{}", server.server_id));
    let member = server.member().await;
    let invite = server.path("/invite");
    denied(
        http.post(&member, &invite),
        StatusCode::FORBIDDEN,
        "missing_permission",
    )
    .await;
    ok(http
        .patch(owner, &everyone)
        .json(&json!({"permissions": ["invite"]})))
    .await;
    assert_eq!(ok(http.post(&member, &invite)).await, server.invite);
    denied(
        http.delete(&member, &invite),
        StatusCode::FORBIDDEN,
        "missing_permission",
    )
    .await;
}

#[tokio::test]
#[ignore = "needs local Postgres, Scylla, Redis, NATS and MinIO"]
async fn role_limits_cross_server_and_input_validation() {
    let server = Community::new().await;
    let other = Community::new().await;
    let (http, owner) = (&server.http, &server.owner);
    let everyone = server.server_id.to_string();
    let admin_role = server.admin_role().await;
    let other_role = other.role("Foreign", &[]).await;
    let other_channel = other.channel("foreign", &[], &[]).await;

    let admin = server.member().await;
    let member = server.member().await;
    ok(server.assign(owner, &admin, &admin_role)).await;

    denied(
        server.assign(owner, &member, &other_role),
        StatusCode::NOT_FOUND,
        "role_not_found",
    )
    .await;
    denied(
        http.patch(owner, &server.path(&format!("/roles/{other_role}")))
            .json(&json!({"name": "Steal"})),
        StatusCode::NOT_FOUND,
        "role_not_found",
    )
    .await;
    denied(
        http.delete(owner, &server.path(&format!("/roles/{other_role}"))),
        StatusCode::NOT_FOUND,
        "role_not_found",
    )
    .await;
    denied(
        http.post(owner, &server.path("/channels")).json(&json!({
            "name": "xserver",
            "access": {"view_role_ids": [other_role], "post_role_ids": []},
        })),
        StatusCode::BAD_REQUEST,
        "invalid_role",
    )
    .await;
    denied(
        http.patch(owner, &server.path(&format!("/channels/{other_channel}")))
            .json(&json!({"name": "steal"})),
        StatusCode::NOT_FOUND,
        "channel_not_found",
    )
    .await;
    denied(
        http.delete(owner, &server.path(&format!("/channels/{other_channel}"))),
        StatusCode::NOT_FOUND,
        "channel_not_found",
    )
    .await;

    denied(
        http.post(owner, &server.path("/channels")).json(&json!({
            "name": "admin-listed",
            "access": {"view_role_ids": [admin_role], "post_role_ids": []},
        })),
        StatusCode::BAD_REQUEST,
        "invalid_role",
    )
    .await;
    denied(
        http.patch(owner, &server.path(&format!("/roles/{admin_role}")))
            .json(&json!({"permissions": []})),
        StatusCode::CONFLICT,
        "built_in_role",
    )
    .await;
    for body in [json!({"name": "All"}), json!({"color": 1})] {
        denied(
            http.patch(owner, &server.path(&format!("/roles/{everyone}")))
                .json(&body),
            StatusCode::CONFLICT,
            "built_in_role",
        )
        .await;
    }
    denied(
        server.assign(owner, &member, &everyone),
        StatusCode::CONFLICT,
        "built_in_role",
    )
    .await;
    denied(
        http.delete(
            owner,
            &server.path(&format!("/members/{}/roles/{everyone}", member.id)),
        ),
        StatusCode::CONFLICT,
        "built_in_role",
    )
    .await;

    ok(server.assign(owner, owner, &admin_role)).await;
    ok(http.delete(
        owner,
        &server.path(&format!("/members/{}/roles/{admin_role}", owner.id)),
    ))
    .await;
    let helper_role = server.role("Helper", &[]).await;
    denied(
        server.assign(&admin, &admin, &helper_role),
        StatusCode::FORBIDDEN,
        "member_above_you",
    )
    .await;

    ok(http
        .patch(owner, &server.path(&format!("/roles/{everyone}")))
        .json(&json!({"permissions": ["manage_roles"]})))
    .await;
    denied(
        http.post(&member, &server.path("/roles"))
            .json(&json!({"name": "RankZero", "color": 0, "permissions": []})),
        StatusCode::FORBIDDEN,
        "role_above_you",
    )
    .await;
    denied(
        http.patch(&member, &server.path(&format!("/roles/{everyone}")))
            .json(&json!({"permissions": []})),
        StatusCode::FORBIDDEN,
        "role_above_you",
    )
    .await;
    ok(http
        .patch(owner, &server.path(&format!("/roles/{everyone}")))
        .json(&json!({"permissions": []})))
    .await;

    for color in [-1, 0x0100_0000] {
        denied(
            http.post(owner, &server.path("/roles"))
                .json(&json!({"name": "BadColor", "color": color, "permissions": []})),
            StatusCode::BAD_REQUEST,
            "invalid_color",
        )
        .await;
    }
    for name in ["".into(), "   ".into(), "a".repeat(51), "a\0b".into()] {
        denied(
            http.post(owner, &server.path("/roles"))
                .json(&json!({"name": name, "color": 0, "permissions": []})),
            StatusCode::BAD_REQUEST,
            "invalid_role_name",
        )
        .await;
    }
    ok(http.post(owner, &server.path("/roles")).json(&json!({
        "name": "é".repeat(50),
        "color": 0x00ff_ffff,
        "permissions": ["kick", "kick"],
    })))
    .await;
    let dedup = ok(http.post(owner, &server.path("/channels")).json(&json!({
        "name": "dedup",
        "access": {"view_role_ids": [everyone, everyone], "post_role_ids": [everyone, everyone]},
    })))
    .await;
    assert_eq!(dedup["view_role_ids"], json!([everyone]));
    for bad_id in ["abc", "999999999999999999999999"] {
        denied(
            http.put(owner, &server.path("/roles/order"))
                .json(&json!({"role_ids": [bad_id]})),
            StatusCode::BAD_REQUEST,
            "bad_id",
        )
        .await;
    }
    denied(
        http.get(owner, &server.path("/members?after_id=-1")),
        StatusCode::BAD_REQUEST,
        "bad_cursor",
    )
    .await;
}

#[tokio::test]
#[ignore = "needs local Postgres, Scylla, Redis, NATS and MinIO"]
async fn fifty_custom_role_limit_and_reorder() {
    let server = Community::new().await;
    let (http, owner) = (&server.http, &server.owner);

    for i in 0..49 {
        server.role(&format!("R{i}"), &[]).await;
    }
    let race = futures::future::join_all((0..4).map(|i| {
        http.post(owner, &server.path("/roles"))
            .json(&json!({"name": format!("Race{i}"), "color": i, "permissions": []}))
            .send()
    }))
    .await;
    let mut created_ok = 0;
    let mut role_limit = 0;
    for res in race {
        let resp = res.unwrap();
        let status = resp.status();
        let body: Value = resp.json().await.unwrap();
        if status == StatusCode::CREATED {
            created_ok += 1;
        } else {
            assert_eq!(
                (status, body["code"].as_str().unwrap()),
                (StatusCode::CONFLICT, "role_limit")
            );
            role_limit += 1;
        }
    }
    assert_eq!((created_ok, role_limit), (1, 3));

    let roles = ok(http.get(owner, &server.path("/roles"))).await;
    let mut custom_ids: Vec<String> = roles
        .as_array()
        .unwrap()
        .iter()
        .filter(|r| r["kind"] == "custom")
        .map(id)
        .collect();
    assert_eq!(custom_ids.len(), 50);
    custom_ids.reverse();
    let reordered = ok(http
        .put(owner, &server.path("/roles/order"))
        .json(&json!({"role_ids": custom_ids})))
    .await;
    let positions: Vec<i64> = reordered
        .as_array()
        .unwrap()
        .iter()
        .filter(|r| r["kind"] == "custom")
        .map(|r| r["position"].as_i64().unwrap())
        .collect();
    assert_eq!(positions, (1..=50).rev().collect::<Vec<_>>());
}

#[tokio::test]
#[ignore = "needs local Postgres, Scylla, Redis, NATS and MinIO"]
async fn concurrent_membership_and_role_mutations_stay_consistent() {
    let server = Community::new().await;
    let (http, owner) = (&server.http, &server.owner);
    let admin_role = server.admin_role().await;
    let r1 = server.role("R1", &[]).await;
    let r2 = server.role("R2", &[]).await;
    let r3 = server.role("R3", &[]).await;
    let admin = server.member().await;
    let joiner = seed_user().await;
    let leaver = server.member().await;
    ok(server.assign(owner, &admin, &admin_role)).await;

    let (kick_res, rename_res, revoke_res, join_res) = tokio::join!(
        http.delete(owner, &server.path(&format!("/members/{}", admin.id)))
            .send(),
        http.patch(&admin, &server.base)
            .json(&json!({"name": "Concurrent"}))
            .send(),
        http.delete(owner, &server.path("/invite")).send(),
        http.post(&joiner, "/servers/join")
            .json(&server.invite)
            .send(),
    );
    for resp in [kick_res, rename_res, revoke_res, join_res] {
        let resp = resp.unwrap();
        assert!(
            !resp.status().is_server_error(),
            "unexpected 5xx: {}",
            resp.status()
        );
    }

    let (leave_res, assign_res) = tokio::join!(
        http.post(&leaver, &server.path("/leave")).send(),
        server.assign(owner, &leaver, &r1).send(),
    );
    for resp in [leave_res, assign_res] {
        let resp = resp.unwrap();
        assert!(
            !resp.status().is_server_error(),
            "unexpected 5xx: {}",
            resp.status()
        );
    }
    let fresh_invite = ok(http.post(owner, &server.path("/invite"))).await;
    ok(http.post(&leaver, "/servers/join").json(&fresh_invite)).await;
    let members = ok(http.get(owner, &server.path("/members"))).await;
    let rejoined = members["members"]
        .as_array()
        .unwrap()
        .iter()
        .find(|m| m["id"] == leaver.id.to_string().as_str())
        .unwrap();
    assert_eq!(rejoined["role_ids"], json!([]));

    let (del_res, ord_res, new_res) = tokio::join!(
        http.delete(owner, &server.path(&format!("/roles/{r3}")))
            .send(),
        http.put(owner, &server.path("/roles/order"))
            .json(&json!({"role_ids": [r1, r2, r3]}))
            .send(),
        http.post(owner, &server.path("/roles"))
            .json(&json!({"name": "R4", "color": 1, "permissions": []}))
            .send(),
    );
    for resp in [del_res, ord_res, new_res] {
        let resp = resp.unwrap();
        assert!(
            !resp.status().is_server_error(),
            "unexpected 5xx: {}",
            resp.status()
        );
    }
    let roles = ok(http.get(owner, &server.path("/roles"))).await;
    let positions: Vec<i64> = roles
        .as_array()
        .unwrap()
        .iter()
        .filter(|r| r["kind"] == "custom")
        .map(|r| r["position"].as_i64().unwrap())
        .collect();
    let expected: Vec<i64> = (1..=(positions.len() as i64)).rev().collect();
    assert_eq!(positions, expected);
}

#[tokio::test]
#[ignore = "needs local Postgres, Scylla, Redis, NATS and MinIO"]
async fn membership_changes_reach_connected_members() {
    let server = Community::new().await;
    let (http, owner) = (&server.http, &server.owner);
    let user = seed_user().await;
    let mut owner_ws = Client::connect(owner).await;
    let ban = server.path(&format!("/bans/{}", user.id));
    let join = || http.post(&user, "/servers/join").json(&server.invite);

    for change in [
        join(),
        http.post(&user, &server.path("/leave")),
        join(),
        http.post(owner, &ban),
        http.delete(owner, &ban),
    ] {
        ok(change).await;
        owner_ws.push(updated(server.server_id)).await;
    }
    owner_ws.no_push(updated(server.server_id)).await;
    owner_ws.close().await;
}
