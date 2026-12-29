use crate::harness::*;
use reqwest::StatusCode;
use serde_json::json;

fn png() -> Vec<u8> {
    let mut image = Vec::new();
    let mut encoder = png::Encoder::new(&mut image, 10, 4);
    encoder.set_color(png::ColorType::Rgb);
    encoder.set_depth(png::BitDepth::Eight);
    encoder
        .write_header()
        .unwrap()
        .write_image_data(&[70; 120])
        .unwrap();
    image
}

#[tokio::test]
#[ignore = "needs local Postgres, Scylla, Redis, NATS and MinIO"]
async fn server_images_follow_membership_and_manage_server_permission() {
    let owner = seed_user().await;
    let member = seed_user().await;
    let outsider = seed_user().await;
    let http = Http::new();
    let created = ok(http
        .post(&owner, "/servers")
        .json(&json!({"name":"Night Shift"})))
    .await;
    let id = created["server"]["id"].as_str().unwrap();
    let base = format!("/servers/{id}");
    let invite = ok(http.post(&owner, &format!("{base}/invite"))).await;
    ok(http.post(&member, "/servers/join").json(&invite)).await;

    for (kind, dimensions) in [("icon", (128, 128)), ("banner", (960, 384))] {
        let path = format!("{base}/{kind}");
        let key = format!("{kind}_hash");
        denied(
            http.put(&member, &path).body(png()),
            StatusCode::FORBIDDEN,
            "missing_permission",
        )
        .await;
        denied(
            http.put(&owner, &path).body("bad"),
            StatusCode::BAD_REQUEST,
            "invalid_image",
        )
        .await;
        ok(http.put(&owner, &path).body(png())).await;
        let servers = ok(http.get(&member, "/servers")).await;
        let hash = servers[0][&key].as_str().unwrap();
        let view = format!("{path}/{hash}");
        expect_status(http.get(&outsider, &view), StatusCode::NOT_FOUND).await;
        let url = ok(http.get(&member, &view)).await;
        let bytes = reqwest::get(url["url"].as_str().unwrap())
            .await
            .unwrap()
            .error_for_status()
            .unwrap()
            .bytes()
            .await
            .unwrap();
        let decoded =
            image::load_from_memory_with_format(&bytes, image::ImageFormat::WebP).unwrap();
        assert_eq!((decoded.width(), decoded.height()), dimensions);
        ok(http.put(&owner, &path).body(png())).await;
        expect_status(http.get(&member, &view), StatusCode::NOT_FOUND).await;
        expect_status(http.delete(&member, &path), StatusCode::FORBIDDEN).await;
    }
    ok(http.delete(&owner, &format!("{base}/banner"))).await;
    let servers = ok(http.get(&member, "/servers")).await;
    assert!(servers[0]["banner_hash"].is_null());
    let icon = servers[0]["icon_hash"].as_str().unwrap();
    let view = format!("{base}/icon/{icon}");
    ok(http.get(&member, &view)).await;
    ok(http.post(&member, &format!("{base}/leave"))).await;
    expect_status(http.get(&member, &view), StatusCode::NOT_FOUND).await;
    ok(http.delete(&owner, &format!("{base}/icon"))).await;
    expect_status(http.get(&owner, &view), StatusCode::NOT_FOUND).await;
}
