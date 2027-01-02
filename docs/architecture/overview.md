# Architecture overview

## In plain terms

Riftnet runs on two main backend programs written in Rust:

- **The API server (`services/api`):** Handles accounts, friends, direct messages, group DMs, hub-hosted community text servers, file upload metadata, notifications settings, and call setup.
- **The media server (`services/media`):** Forwards live voice, screen-share video, and call data channels (laser pointer, Share Play input) between call participants.

The web app and the Electron desktop app share one React codebase (`client/`). Everything runs on the main Riftnet hub today, including community text servers.

Longer term, the architecture is designed around a **hub + independent nodes** model where communities can also self-host their own server node (or run one from their own PC) while keeping one Riftnet account on the hub. Independent/federated nodes are planned, not shipped yet.

## Technical architecture

### What runs today (the hub)

```mermaid
flowchart LR
    Client["Web / Electron client"] -- "HTTP + Protobuf WS" --> API["services/api (Rust / Axum)"]
    Client -- "WebRTC UDP" --> Media["services/media (Rust / str0m SFU)"]
    API --> PG[("Postgres: accounts, friends, servers, settings, attachments")]
    API --> Scylla[("ScyllaDB: DM, group & channel messages, reactions, read state")]
    API --> Redis[("Redis: presence, rate limits, embed cache")]
    API --> S3[("MinIO / R2: attachments, avatars, banners")]
    API <--> NATS(("NATS: live fan-out + media control"))
    Media <--> NATS
```

- **Accounts and social graph:** Stored in Postgres (mainly `users`, `friendships`, `user_blocks`, `user_reports`, `servers`, `server_channels`, `notification_preferences`, `attachments`, `bots`).
- **DM, group, and server channel messages:** Stored in ScyllaDB for high write throughput and fast recent-history reads.
- **Live delivery:** Every API instance connects to NATS to push messages, presence updates, and call events to connected WebSockets, and to coordinate with `services/media`.
- **Media:** `services/media` runs on a host with a public UDP port (see [deployment.md](deployment.md)).

### Planned model: hub + independent nodes

In the future node model:

```mermaid
flowchart TD
    HUB["HUB (Riftnet)\naccounts, login, friends, DMs,\nprofiles, server directory"]
    HUB -- signed token --> N1["Node (hosted by us)"]
    HUB -- signed token --> N2["Node (self-hosted)"]
    HUB -- signed token --> N3["Node (use my PC)"]
    N1 & N2 & N3 -.- R["channels, messages, roles,\nvoice/video SFU, files, plugins"]
```

- **Hub** proves who you are (issues short-lived signed tokens).
- **Node** controls what you can do on that community server.
- Hosted nodes will share one multi-tenant cluster separated by `server_id` rather than running one database per server.
- Self-hosted nodes will use the same binary with a storage profile matched to community size (Small / Medium / Big; see [messaging.md](messaging.md#node-profiles-planned-for-self-hosted-nodes)).

### Failure modes (hub + nodes design)

| Problem | Behavior |
| --- | --- |
| Community node offline | DMs keep working because they live on the hub |
| Malicious node | Cannot forge hub identities; can only access its own channels |
| Illegal content | Removed from the directory or blocked at the hub |
| NAT on self-hosted node | Optional relay/tunnel |
| Hub briefly unreachable | Existing signed tokens stay valid until expiry |
| Version mismatch | Versioned Protobuf contracts |
