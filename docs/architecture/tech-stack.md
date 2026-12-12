# Tech stack

## Backend

- **Rust:** `tokio` (async runtime), `axum` (HTTP/WebSocket).
- **Postgres:** users, friends, settings, permissions.
- **Redis:** presence, caches (e.g. permissions).
- **ScyllaDB + NATS:** the hub's DM messages from day 1, and the Big node profile. See [messaging.md](messaging.md).
- **Zitadel:** auth provider, self-hosted. See [identity-auth.md](identity-auth.md).
- **coturn:** TURN relay for P2P calls that can't connect directly (after the MVP).
- **Object storage:** MinIO or Cloudflare R2 for the file relay/cache.

## Client

- **React + TypeScript + Vite**, one UI codebase for desktop (Electron) and web. Mobile is a separate React Native app (`mobile/`).
- A `Platform` interface hides the difference: the desktop app talks to the Electron main process through a small preload bridge (`window.riftnet`); web uses browser APIs only.
- **Rust** stays where the OS needs native code: a Node addon (`client/native`) for Share Play input and the push-to-talk hotkey.

### Why Electron (2026-12-06)

- We started on Tauri for its size (~10 MB vs ~100 MB) and RAM. But Tauri uses each OS's webview, and WebKitGTK on Linux can't do WebRTC well enough for calls and screen share.
- Electron ships Chromium, so WebRTC, `getDisplayMedia` and codecs are the same on Windows and Linux. One engine to test.
- The cost is install size and RAM. Keeping "<1 GB" is on **our UI code**.
- Security: `contextIsolation`, sandboxed renderer, no Node in the page, and an allow-list of IPC commands and events (`client/electron`).

## Media

- **WebRTC:** client = Google libwebrtc via LiveKit's Rust crates; SFU = `str0m`.
- Native capture: DXGI (Windows), ScreenCaptureKit (macOS), PipeWire (Linux).
- Hardware encode: NVENC / AMF / QSV / VideoToolbox (macOS). AV1 when available, H.264 fallback.
- Audio: `cpal` (capture/playback), Opus, libwebrtc's audio processing (AEC, noise suppression).

## Protocol

- **Protobuf** for everything except media. See [protocol.md](protocol.md).

## Observability (from day 1, not optional)

- `tracing` crate for structured logs and spans.
- Prometheus metrics at `/metrics`.
- OpenTelemetry (OTLP) export of logs, traces and metrics to SigNoz. See [observability.md](observability.md).

## Hosting

- Hetzner / OVH. **Never AWS for media**: bandwidth is 50–90x more expensive.
