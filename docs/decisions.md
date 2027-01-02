# Decisions

This page logs the major technical and product choices behind Riftnet so contributors know why the system is built the way it is, and which questions are still open.

## Decision log

| Date | Decision | Why | Doc |
| --- | --- | --- | --- |
| 2026-11-13 | Start with DMs and small groups; independent community nodes come later | Prove core chat, voice, and screen sharing before federation | [mvp](product/mvp.md) |
| 2026-11-13 | Ship server-routed media and files first (`str0m` SFU + S3 storage); add P2P later | One path to build and debug without NAT/TURN issues on day one | [calls](architecture/calls.md), [files](architecture/files.md) |
| 2026-11-13 | Node profiles Small / Medium / Big (SQLite -> Postgres -> ScyllaDB + NATS) behind traits | Keep self-hosting light while our hosted infra scales | [messaging](architecture/messaging.md) |
| 2026-11-13 | Run the hub on ScyllaDB + NATS from day one for DMs | Every user's DMs live on the hub, so it grows first | [messaging](architecture/messaging.md) |
| 2026-11-13 | Hosted nodes share one multi-tenant cluster | One database per server is too expensive | [overview](architecture/overview.md) |
| 2026-11-13 | Protobuf for WebSocket frames; HTTP + JSON for request/reply endpoints | Shared schema, fast parsing, codegen for future SDKs, easy `curl` testing for REST | [protocol](architecture/protocol.md) |
| 2026-11-13 | WebRTC for voice and video; QUIC rejected for now | Built-in NAT traversal, jitter buffer, congestion control, and browser support | [voice-video](architecture/voice-video.md) |
| 2026-11-13 | Rust SFU using `str0m` | Small, sans-IO, fits our Rust stack, easy to test and trace | [calls](architecture/calls.md) |
| 2026-11-13 | Audio cleanup on the sender; per-person mixing on the receiver | Echo cancellation needs the sender; receiver mixing gives per-person volume and EQ | [voice-video](architecture/voice-video.md) |
| 2026-11-13 | Store DMs on the hub, keep content as opaque bytes for future MLS E2E | Offline delivery works today without blocking end-to-end encryption later | [dms](architecture/dms.md) |
| 2026-11-13 | Cap group DMs at 5 people | Keeps groups small and manageable for future P2P uploads | [dms](architecture/dms.md) |
| 2026-11-13 | License: AGPL-3.0 | Forks, including hosted ones, stay open source | [LICENSE](../LICENSE) |
| 2026-11-13 | Our own tokens: Ed25519 access (15 min) + opaque refresh (30 days, rotated with reuse detection) | Stateless verification on every service and device-level revocation | [identity-auth](architecture/identity-auth.md) |
| 2026-11-13 | Frontend: React + Vite + Tailwind + TanStack Router/Query + Zustand + React Hook Form + Zod | Cohesive, typed stack shared by web and desktop | [frontend](architecture/frontend.md) |
| 2026-11-13 | Observability from day one (`tracing` + Prometheus + opt-in OTLP/SigNoz) | Hard to bolt on later; one standard pipeline for logs, traces, and metrics | [observability](architecture/observability.md) |
| 2026-11-13 | Monetize HQ audio bots on audio quality and infra, never on music content | Clean revenue idea without paywalling core user features | [monetization](product/monetization.md) |
| 2026-11-22 | Internal codename Adept; public brand later set to Riftnet | Clear identity for gamers and coaches | [brand](product/brand.md) |
| 2026-12-04 | Drop Zitadel; handle accounts and Argon2id password hashing directly in `services/api` | Zitadel added setup friction and extra HTTP hops per login; we already owned tokens and devices | [identity-auth](architecture/identity-auth.md) |
| 2026-12-05 | Email over SMTP with 6-digit codes for verification and password reset | Provider-agnostic; codes work in the desktop app without deep links | [identity-auth](architecture/identity-auth.md) |
| 2026-12-06 | Replace Tauri with Electron; keep Rust as a Node addon (`client/native`) for Share Play and push-to-talk | WebKitGTK WebRTC was unreliable on Linux; Chromium gives one WebRTC engine across Windows and Linux | [tech-stack](architecture/tech-stack.md) |
| 2026-12-18 | Google login (no GitHub, no Apple for now): system browser; desktop catches the redirect on `127.0.0.1` (RFC 8252), web on `/auth/callback`; one-time code + PKCE swap for our tokens. Auto-link only verified-to-verified emails | No deep links or installer changes; standard native-app flow; blocks pre-registration takeover | [identity-auth](architecture/identity-auth.md) |
| 2026-12-20 | Server roles add permissions up; each channel lists which roles can see and post, with no per-channel deny rules | Much easier to understand than allow/deny grids, and covers private and read-only channels | [servers](features/servers.md#roles) |

## Open questions

### Technical

- [ ] Peer-to-peer call transport (trusted direct mode + TURN fallback)
- [ ] Higher frame rate screen sharing and user-selectable resolution/FPS controls
- [ ] Server voice channels
- [x] Desktop sessions use OS-backed Electron safeStorage when available. See [frontend](architecture/frontend.md).
- [ ] Production observability backend (self-hosted SigNoz vs Grafana stack) and trace sampling
- [ ] Standalone / self-hosted community nodes and hub-to-node trust
- [ ] Custom profile/CSS security if themes are added

### Product

- [ ] Moderation review UI for submitted user and message reports (blocking and reporting are shipped in [safety.md](features/safety.md))
- [ ] macOS desktop packaging and signing
- [ ] Managed node hosting and pricing launch
- [ ] Coaching and LFG discovery features
