# Riftnet documentation

Riftnet is an open-source chat, voice, and screen-sharing app for gamers, squads, and coaches.

Every page starts with a plain-English summary of how things work and what is supported today, followed by the technical details for contributors.

## Start here

1. [Feature map](features/README.md): what ships today in the web app, desktop app, and API, and how to test each feature.
2. [Project idea](product/README.md): what Riftnet aims to become and what is still planned.
3. [Architecture overview](architecture/overview.md): how the backend services, client, and future self-hosted nodes fit together.
4. [Decisions](decisions.md): major technical and product choices, with dates and reasoning.

## Feature guides (what ships today)

| Doc | Covers |
| --- | --- |
| [features/README.md](features/README.md) | Index of every shipped feature |
| [features/auth.md](features/auth.md) | Accounts, passwords, email codes, sessions |
| [features/messaging.md](features/messaging.md) | DMs, group DMs, Markdown, replies, reactions, media embeds |
| [features/servers.md](features/servers.md) | Hub-hosted community servers, text channels, invites, bans |
| [features/bots.md](features/bots.md) | Bot settings, API keys, adding bots to servers |
| [features/bot-sdk.md](features/bot-sdk.md) | Writing bots in TypeScript or JavaScript |
| [features/calls.md](features/calls.md) | Voice calls, 1080p60 screen share, noise suppression, clips, laser pointer, voice mixer |
| [features/desktop.md](features/desktop.md) | Electron desktop app, screen picker, push-to-talk, Share Play, updates |
| [features/attachments.md](features/attachments.md) | Chunked file uploads, previews, 100 MiB default cap, 7-day retention |
| [features/friends.md](features/friends.md) | Friend requests, online presence, manual game activity, joining calls |
| [features/profiles.md](features/profiles.md) | Display name, bio, pronouns, custom status, avatar, banner, accent color |
| [features/notifications.md](features/notifications.md) | Desktop popups, in-app toasts, per-chat mutes, privacy modes |
| [features/safety.md](features/safety.md) | Blocking users and reporting accounts or messages |

## Architecture (how it is built)

| Doc | Topic | State |
| --- | --- | --- |
| [overview.md](architecture/overview.md) | Hub today, federated nodes later, failure modes | Decided |
| [tech-stack.md](architecture/tech-stack.md) | Rust backend, React/Electron client, databases, hosting | Decided |
| [identity-auth.md](architecture/identity-auth.md) | Local Argon2id accounts, Ed25519 tokens, device sessions | Shipped |
| [backend.md](architecture/backend.md) | Rust service layout, feature layers, tests, load tests | Shipped |
| [frontend.md](architecture/frontend.md) | React stack, folder rules, Electron bridge, auth states | Shipped |
| [protocol.md](architecture/protocol.md) | HTTP + Protobuf WebSocket, reconnect sync, rate limits | Shipped |
| [messaging.md](architecture/messaging.md) | Message delivery, replies, reactions, Markdown, embeds, node profiles | Shipped |
| [dms.md](architecture/dms.md) | ScyllaDB schema, nonces, edits, deletes, unread counts, future E2E | Shipped |
| [calls.md](architecture/calls.md) | WebRTC SFU (`str0m`), signaling, screen share, Share Play, laser pointer | Shipped |
| [voice-video.md](architecture/voice-video.md) | Current WebRTC audio/video pipeline and future transport plans | Mixed (shipped + planned) |
| [files.md](architecture/files.md) | Current S3 chunked uploads and future P2P/relay file design | Mixed (shipped + planned) |
| [friends.md](architecture/friends.md) | Friendship storage, HTTP routes, live updates | Shipped |
| [presence.md](architecture/presence.md) | Redis presence, heartbeats, manual game activity | Shipped |
| [profiles.md](architecture/profiles.md) | Profile fields, WebP avatar/banner pipeline, live updates | Shipped |
| [user-settings.md](architecture/user-settings.md) | Notification preferences, conversation mutes, presence persistence | Shipped |
| [observability.md](architecture/observability.md) | Logs, traces, Prometheus + OTLP/SigNoz, no-secrets rule | Shipped |
| [deployment.md](architecture/deployment.md) | Production home server + media VPS, CI deploys, desktop releases, site | Shipped |

## Product and brand

| Doc | Topic | State |
| --- | --- | --- |
| [product/README.md](product/README.md) | Product summary and links | Active |
| [product/vision.md](product/vision.md) | Long-term goals, audience, scale targets | Decided |
| [product/mvp.md](product/mvp.md) | Original MVP scope and build order | Historical reference |
| [product/tiers-and-costs.md](product/tiers-and-costs.md) | Planned free vs paid tiers and cost estimates | Estimates |
| [product/monetization.md](product/monetization.md) | Revenue ideas | Brainstorm |
| [product/developers.md](product/developers.md) | Bots and the TypeScript SDK today, plus future SDKs and plugins | Partly shipped |
| [product/brand.md](product/brand.md) | Riftnet brand, tone, and taglines | Active |
| [brand/README.md](brand/README.md) | Logo files, colors, and animation assets | Reference |

## Conventions

- Keep shipped behavior separate from planned work. Never describe a planned feature as live.
- Cost and capacity numbers are estimates until benchmarked.
- Log closed architectural decisions in [decisions.md](decisions.md) with the date.
