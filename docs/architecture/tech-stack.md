# Tech stack

## In plain terms

Riftnet uses Rust for the backend and native desktop helpers so the servers stay fast and predictable, and React with TypeScript for the user interface so the web app and desktop app share the same code. Electron wraps the React app on Windows and Linux so both platforms use the exact same Chromium audio and video engine.

## Backend (Rust)

- **Runtime and HTTP/WS:** `tokio` and `axum` (`services/api`).
- **Media SFU:** `str0m` (`services/media`), a sans-IO WebRTC library in Rust.
- **Postgres 17:** Accounts, sessions, friends, profiles, safety blocks/reports, community servers/channels, attachment metadata, and user settings.
- **ScyllaDB 2025.1:** DM and group DM conversations, all messages (server channels too), reactions, and read states.
- **Redis 8:** Online presence, gaming activity labels, distributed per-user rate limits, WebSocket slot caps, and link-embed preview cache.
- **NATS 2.11:** Event bus for live WebSocket fan-out and internal `api` <-> `media` signaling.
- **Object storage:** S3-compatible storage (MinIO in dev/prod; compatible with Cloudflare R2) for attachments, avatars, and banners.
- **Authentication:** Managed directly by `services/api` with Argon2id password hashing and Ed25519 access tokens and optional Google sign-in (no outside identity service; see [identity-auth.md](identity-auth.md)).
- **Email:** Optional SMTP via `lettre` (Mailpit in local dev; logs to stdout if unset).
- **Planned (not running today):** `coturn` TURN relay for networks that block UDP or direct peer-to-peer links.

## Client (web and desktop)

- **UI:** React 19, TypeScript, Vite, Tailwind CSS v4, TanStack Router, TanStack Query, Zustand, React Hook Form, Zod (`client/src/`). The Android app is a React Native (Expo) workspace in `mobile/`.
- **Desktop shell:** Electron (`client/electron/`) with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, a custom `app://riftnet` protocol, and an allow-listed preload bridge (`window.riftnet`).
- **Native Rust addon:** `client/native` (N-API) wraps `libs/share-play` for Share Play keyboard/mouse injection and `global-hotkey` for system-wide push-to-talk. On Windows it also captures the screen on the graphics card.
- **Audio denoising:** `client/denoise` compiles DeepFilterNet 3 to WebAssembly (`deepFilter.wasm.gz`), paired with `@sapphi-red/web-noise-suppressor` (RNNoise) as a fallback.

### Why Electron replaced Tauri (2026-12-06)

We initially started with Tauri for smaller binary size and lower RAM. Because Tauri relies on each OS's system webview, WebKitGTK on Linux could not deliver reliable WebRTC audio and screen sharing. Moving to Electron gave us one Chromium WebRTC engine across Windows and Linux, while keeping Rust as a small native addon where OS integration is required. Keeping memory usage low is now handled in our React UI and media lifecycle code.

## Media

- **WebRTC:** Standard Chromium/browser WebRTC APIs on web and Electron; `str0m` SFU on the server (`services/media`).
- **Screen capture:** `getDisplayMedia`, backed by Riftnet's own source picker in Electron. The Windows app then switches to its own Windows Graphics Capture code in `client/native`, and stays on `getDisplayMedia` if that can't start.
- **Audio:** Browser capture and playback, 48 kHz Opus, DeepFilterNet/RNNoise suppression, per-person Web Audio mixing, adaptive voice leveling, and 5-band per-friend EQ.
- Earlier Tauri and `libwebrtc` experiments were retired when the app moved to Electron.

## Protocol

- **Protobuf (`proto/v1/*.proto`):** Used for all WebSocket frames and internal `api` <-> `media` NATS messages. Compiled by `protox`/`prost` in Rust and `buf`/`@bufbuild/protobuf` in TypeScript.
- **HTTP + JSON:** Used for auth, profiles, friends, servers, settings, attachments, embeds, bots, `/health`, and `/metrics`.

## Observability

- `tracing` for structured logs and spans.
- Prometheus `/metrics` on both `api` and `media`.
- Optional OpenTelemetry (OTLP/gRPC) export for logs, traces, and metrics (tested locally with SigNoz). See [observability.md](observability.md).

## Hosting

- Production runs on a main server for the API and databases, plus a separate server with a public UDP port for `services/media`. See [deployment.md](deployment.md).
- For future scaling, prefer bandwidth-efficient bare metal or VPS hosts (such as Hetzner or OVH) rather than AWS for media egress.
