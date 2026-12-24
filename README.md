# Riftnet

Riftnet is an open-source chat, voice, and screen-sharing app for gamers, squads, and coaches. The backend runs in Rust, and the web and desktop apps share one React codebase (packaged with Electron on desktop).

## What it does today

- **Chat and communities:** 1-on-1 direct messages, group DMs (up to 5 people), and hub-hosted community servers with text channels. DMs and groups support Markdown, replies, edits, deletes, emoji reactions, file attachments (up to 100 MiB per file), and media embeds (YouTube, TikTok, Instagram, Bilibili, X, Streamable).
- **Voice calls and screen sharing:** Calls in 1-on-1 and group DMs route through our Rust media server (SFU). You can talk with built-in DeepFilterNet noise suppression, adjust per-person volume and a 5-band EQ, and share your screen at up to 1440p with optional screen audio and an experimental 120 fps setting.
- **Coaching and squad tools:** Viewers can zoom into a shared screen (1x to 8x) and point with a live laser dot. Hosts can save rolling 15, 30, or 60 second video clips of their own shared screen. On Windows and Linux X11 desktop builds, a host can also grant a viewer temporary keyboard and mouse control through Share Play.
- **Safety and presence:** Online, idle, do not disturb, and invisible presence states, manual game activity labels, per-chat mutes, desktop notifications, user blocking, and abuse reporting.

**Long-term goals (not shipped yet):** camera video calls, server voice channels, end-to-end encrypted DMs, unlimited peer-to-peer file transfers, and self-hosted federated nodes.

See the [feature map](docs/features/README.md) for what ships today, the [project idea](docs/product/README.md) for long-term plans, and the [documentation index](docs/README.md) for the full guide.

## Repository layout

```text
proto/            Protobuf API contracts (source of truth for client and server)
services/         Backend binaries
  api/            HTTP + WebSocket server (accounts, friends, DMs, servers, signaling)
  media/          Rust WebRTC SFU (forwards call audio, screen video, and data channels)
libs/             Shared Rust crates
  client-shared/  TypeScript shared by the desktop/web client and the mobile app
  client-core/    Reserved for future SDK work (currently a minimal ping encoder)
  common/         Snowflake IDs, NATS helpers, OpenTelemetry tracing setup
  protocol/       Rust types generated from proto/
  share-play/     Remote keyboard and mouse input engine for Share Play hosts
client/
  src/            React + TypeScript + Tailwind UI (shared by web and desktop)
  electron/       Electron main process and preload bridge
  native/         Rust N-API addon for Share Play input and global push-to-talk
  denoise/        DeepFilterNet WebAssembly build for client-side noise suppression
site/             Public marketing website (riftnet.app, Cloudflare Workers)
tools/
  mock/           Retained WebSocket mock and real API smoke tests
  loadtest/       Rust and k6 load tests
  lint/           Repository lint rules
  release/        Desktop packaging and update-feed scripts
scripts/          Smoke checks and deployment helpers
.agents/skills/   Verification instructions and isolated auth smoke helper
infra/            Local Docker Compose, production, and load-test stacks
docs/             Feature guides, architecture docs, and product notes
```

## Requirements

- Rust stable (edition 2024; 1.94.1 or later for the locked dependencies), Node 24, pnpm 11, Docker
- No `protoc` install is needed. Rust compiles protos with `protox`, and TypeScript uses `buf` from npm.

## Quick start

```sh
pnpm install
pnpm gen                    # generate TypeScript types from proto/

# Start local dependencies (Postgres, ScyllaDB, NATS, Redis, MinIO, Mailpit)
docker compose -f infra/docker-compose.yml up -d --wait

# Start the API (http://127.0.0.1:7100)
cargo run -p api

# Optional: start the media server for voice calls and screen sharing (UDP :7110)
cargo run -p media

# In separate terminals, with the API running
pnpm dev                    # web UI on http://localhost:7104
pnpm desktop                # same UI inside Electron

# Run end-to-end auth checks
scripts/smoke-auth.sh
```

`pnpm mock` starts a retained WebSocket fixture server on port 7101, but it does not implement the HTTP login endpoints required by the current client.

### Reusable development accounts

Set `DEV_SEED_PASSWORD` once in your local `.env` and start the API with `cargo run -p api`.
Choose a unique test password with 8–128 characters, including uppercase, lowercase, a digit and a symbol.
Sign in with `maya@example.test`, `leo@example.test` or `nora@example.test` using that password.
Each account starts with two direct chats and three messages per chat, plus two servers:

| Server | Owner | Other members | Channels to try |
| --- | --- | --- | --- |
| Game Night | Maya | Leo is an Admin, Nora is a Raider | `#announcements` is read-only, `#staff` is private, `#raids` is for Raiders |
| Study Group | Leo | Maya is a Moderator who can kick and ban, Nora has no role | `#resources` is read-only except for Moderators |

Seeding runs only in debug builds with `APP_ENV=development` (the local default).
Use a dedicated development database and Scylla keyspace. Restarts keep existing chats and servers. A server is only created again if its owner no longer has one with that name.
If credentials or usernames conflict, startup stops without resetting them.
Unset the variable to disable seeding. The accounts and messages remain available.

## Desktop app

`pnpm desktop` builds the Rust native addon, then starts Vite and Electron together. To build a local unpacked package, run `pnpm --filter client desktop:build` (output goes to `client/release/`). CI builds Windows (NSIS) and Linux (AppImage) releases, plus an MSIX for the Microsoft Store; see [deployment](docs/architecture/deployment.md#5-release-the-desktop-app).

The Linux AppImage needs FUSE 2. On Ubuntu 22.04+, install it with `sudo apt install libfuse2t64` (`libfuse2` on older releases).

## Observability (optional)

Logs, traces, and metrics can be exported over OTLP to SigNoz (running separately on port 8080):

```sh
OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:4317 cargo run -p api
```

You can also set this in `.env` (see [.env.example](.env.example)), then open `http://127.0.0.1:8080` -> Services -> `api`. When unset, services log to stdout only. See [observability](docs/architecture/observability.md).

## Local ports

| Service | Port |
| --- | --- |
| api | 7100 |
| WebSocket mock | 7101 |
| Vite dev | 7104 |
| MinIO | 7106 (S3 API), 7107 (console) |
| Mailpit | 7108 (SMTP), 7109 (UI) |
| media (SFU) | 7110 (UDP), 7111 (metrics/ready) |
| Postgres | 55432 |
| ScyllaDB | 9042 |
| NATS | 4222 |
| Redis | 6379 |
| SigNoz | 8080 (UI), 4317 (OTLP) |

## Testing from other devices (Tailscale)

Tailscale provides MagicDNS and HTTPS for testing across devices on your tailnet:

```sh
tailscale serve --bg --https=7103 http://127.0.0.1:7104   # web UI
tailscale serve --bg --https=7099 http://127.0.0.1:7100   # api
```

Start the stack, `cargo run -p api`, and `pnpm dev`, then open `https://<your-machine>.ts.net:7103` from another device. When opened over `*.ts.net`, the UI selects the matching Tailscale API URL automatically.

## Website

The two frontend packages have separate jobs:

| Folder | Purpose | Local command |
| --- | --- | --- |
| `client/` | Main web and desktop app, connected to the API | `pnpm dev` |
| `site/` | Public website (`riftnet.app`) and the docs at `/docs/`, built from [docs/](docs/README.md) | `pnpm --filter site dev` |

Run both commands from the repository root. See [deployment](docs/architecture/deployment.md#6-landing-site-riftnetapp) for Cloudflare Workers deployment settings.

## Changing the API

1. Edit a `.proto` file in `proto/`.
2. Run `pnpm gen` (TypeScript) and `cargo build` (Rust) to regenerate types.
3. Both sides fail to compile if they drift from the contract.

## Verify a feature

Pick a guide from the [feature map](docs/features/README.md). For isolated auth checks and verification rules, see the [verification skill](.agents/skills/verify-adept/SKILL.md).

## Checks

```sh
cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
pnpm gen
pnpm format:check
pnpm lint:comments
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm proto:lint
pnpm audit --prod
```

CI also runs dependency audits, container builds, deployment checks, and protobuf compatibility checks (see [.github/workflows/ci.yml](.github/workflows/ci.yml)). Run [integration tests](docs/architecture/backend.md#integration-tests) separately against local Docker dependencies.

## License

[AGPL-3.0](LICENSE). Forks, including hosted ones, must stay open source.
