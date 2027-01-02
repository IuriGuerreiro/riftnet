use std::time::Duration;

use futures::{SinkExt, StreamExt};
use protocol::Message as _;
use protocol::v1::{Authenticate, Envelope, envelope::Payload};
use reqwest::{Method, StatusCode, header::*};
use tokio::io::AsyncWriteExt;
use tokio::net::TcpStream;
use tokio_tungstenite::tungstenite::{
    Message,
    protocol::frame::{
        Frame,
        coding::{Data, OpCode},
    },
};
use tokio_tungstenite::{WebSocketStream, client_async};

use crate::harness::{ALLOWED_ORIGIN, Http, expect_status, seed_user, server};

const UNTRUSTED: &str = "https://app.example.test.invalid";
const BODY_LIMIT: usize = 1024 * 1024;
const WS_LIMIT: usize = 64 * 1024;

#[tokio::test]
#[ignore = "needs infra: docker compose up"]
async fn cors_only_exposes_bearer_responses_to_configured_origins() {
    let user = seed_user().await;
    let http = Http::new();
    for origin in [ALLOWED_ORIGIN, UNTRUSTED, "null"] {
        let response = http
            .get(&user, "/me")
            .header(ORIGIN, origin)
            .send()
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::OK);
        let headers = response.headers();
        assert_eq!(
            headers
                .get(ACCESS_CONTROL_ALLOW_CREDENTIALS)
                .map(|v| v.as_bytes()),
            (origin == ALLOWED_ORIGIN).then_some("true".as_bytes())
        );
        if origin == ALLOWED_ORIGIN {
            assert_eq!(headers[ACCESS_CONTROL_ALLOW_ORIGIN], origin);
        } else {
            assert!(!headers.contains_key(ACCESS_CONTROL_ALLOW_ORIGIN));
        }
    }
}

#[tokio::test]
#[ignore = "needs infra: docker compose up"]
async fn cors_preflight_allows_only_configured_origins_methods_and_headers() {
    let client = reqwest::Client::new();
    for origin in [ALLOWED_ORIGIN, UNTRUSTED] {
        let response = client
            .request(Method::OPTIONS, format!("http://{}/me", server().addr))
            .header(ORIGIN, origin)
            .header(ACCESS_CONTROL_REQUEST_METHOD, "PATCH")
            .header(
                ACCESS_CONTROL_REQUEST_HEADERS,
                "authorization, content-type, x-riftnet-session",
            )
            .send()
            .await
            .unwrap();
        assert!(response.status().is_success());
        let headers = response.headers();
        assert_eq!(
            headers
                .get(ACCESS_CONTROL_ALLOW_CREDENTIALS)
                .map(|v| v.as_bytes()),
            (origin == ALLOWED_ORIGIN).then_some("true".as_bytes())
        );
        if origin == UNTRUSTED {
            assert!(!headers.contains_key(ACCESS_CONTROL_ALLOW_ORIGIN));
            continue;
        }
        assert_eq!(headers[ACCESS_CONTROL_ALLOW_ORIGIN], origin);
        for (name, expected) in [
            (
                ACCESS_CONTROL_ALLOW_METHODS,
                vec!["DELETE", "GET", "PATCH", "POST", "PUT"],
            ),
            (
                ACCESS_CONTROL_ALLOW_HEADERS,
                vec![
                    "authorization",
                    "content-type",
                    "x-chunk-blake3",
                    "x-riftnet-session",
                ],
            ),
        ] {
            let mut values: Vec<_> = headers[name]
                .to_str()
                .unwrap()
                .split(',')
                .map(str::trim)
                .collect();
            values.sort_unstable();
            assert_eq!(values, expected);
        }
    }
}

#[tokio::test]
#[ignore = "needs infra: docker compose up"]
async fn a_valid_access_token_in_cookies_cannot_authenticate() {
    let user = seed_user().await;
    let client = reqwest::Client::new();
    let request = || {
        client
            .get(format!("http://{}/me", server().addr))
            .header(ORIGIN, ALLOWED_ORIGIN)
            .header(
                COOKIE,
                format!("access_token={0}; token={0}; session={0}", user.token),
            )
    };
    let response = request().send().await.unwrap();
    assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
    assert_eq!(
        response.json::<serde_json::Value>().await.unwrap()["code"],
        "missing_token"
    );
    expect_status(request().bearer_auth("invalid"), StatusCode::UNAUTHORIZED).await;
    expect_status(request().bearer_auth(&user.token), StatusCode::OK).await;
}

#[tokio::test]
#[ignore = "needs infra: docker compose up"]
async fn default_json_body_limit_is_inclusive_at_one_mib() {
    let user = seed_user().await;
    let http = Http::new();
    for (size, status) in [
        (BODY_LIMIT, StatusCode::OK),
        (BODY_LIMIT + 1, StatusCode::PAYLOAD_TOO_LARGE),
    ] {
        let mut body = br#"{"messages":false}"#.to_vec();
        body.resize(size, b' ');
        expect_status(
            http.patch(&user, "/me/settings/notifications")
                .header(CONTENT_TYPE, "application/json")
                .body(body),
            status,
        )
        .await;
    }
}

async fn socket() -> WebSocketStream<TcpStream> {
    let addr = server().addr;
    let stream = TcpStream::connect(addr).await.unwrap();
    client_async(format!("ws://{addr}/ws"), stream)
        .await
        .unwrap()
        .0
}

// INVARIANT: Only envelopes accepted by the transport reach token verification.
fn auth_message(size: usize) -> Vec<u8> {
    let envelope = |len| Envelope {
        id: 1,
        payload: Some(Payload::Authenticate(Authenticate {
            access_token: "x".repeat(len),
        })),
    };
    let overhead = envelope(size).encoded_len() - size;
    let bytes = envelope(size - overhead).encode_to_vec();
    assert_eq!(bytes.len(), size);
    bytes
}

async fn assert_gateway_error(mut ws: WebSocketStream<TcpStream>, expected: &str) {
    let reply = tokio::time::timeout(Duration::from_secs(5), ws.next())
        .await
        .expect("gateway response timed out")
        .unwrap()
        .unwrap();
    let Message::Binary(bytes) = reply else {
        panic!("expected binary reply")
    };
    let Some(Payload::Error(error)) = Envelope::decode(bytes).unwrap().payload else {
        panic!("expected gateway error")
    };
    assert_eq!(error.code, expected);
}

#[tokio::test]
#[ignore = "needs infra: docker compose up"]
async fn websocket_frame_limit_is_inclusive_at_64_kib() {
    let mut ws = socket().await;
    ws.send(Message::Binary(auth_message(WS_LIMIT).into()))
        .await
        .unwrap();
    assert_gateway_error(ws, "invalid_token").await;

    // INVARIANT: The frame header alone must trigger rejection before message assembly.
    let mut ws = socket().await;
    let mut header = vec![0x82, 0xff];
    header.extend_from_slice(&((WS_LIMIT + 1) as u64).to_be_bytes());
    header.extend_from_slice(&[1, 2, 3, 4]);
    ws.get_mut().write_all(&header).await.unwrap();
    assert_gateway_error(ws, "closed").await;
}

#[tokio::test]
#[ignore = "needs infra: docker compose up"]
async fn websocket_fragmented_message_limit_is_inclusive_at_64_kib() {
    for (size, expected) in [(WS_LIMIT, "invalid_token"), (WS_LIMIT + 1, "closed")] {
        let mut ws = socket().await;
        let mut first = auth_message(size);
        let last = first.split_off(WS_LIMIT / 2);
        for (bytes, opcode, fin) in [(first, Data::Binary, false), (last, Data::Continue, true)] {
            ws.send(Message::Frame(Frame::message(
                bytes,
                OpCode::Data(opcode),
                fin,
            )))
            .await
            .unwrap();
        }
        assert_gateway_error(ws, expected).await;
    }
}
