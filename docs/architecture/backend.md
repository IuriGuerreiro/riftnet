# Backend structure

## In plain terms

The Rust backend (`services/api`) is organized by feature: auth, users, friends, messaging, calls, servers, attachments, safety, settings, embeds, bots, and more. Every feature follows the same three-layer pattern (controller -> service -> repository) so business logic stays separate from HTTP routing and database queries, and can be unit-tested without Docker.

## Folder layout

```text
services/api/src/
├── main.rs              start the server and graceful shutdown
├── app.rs               wire repos, clients, services, and mount routes
├── config.rs            environment variables (+ .env)
├── common/              shared infrastructure
│   ├── error.rs         ApiError -> JSON { code, message }; RepoError
│   ├── db.rs            Postgres pool and migrations
│   ├── scylla.rs        ScyllaDB connection and LWT helpers
│   ├── redis.rs         Redis connection
│   ├── events.rs        EventBus trait + NATS implementation
│   ├── storage.rs       S3 / MinIO file store
│   ├── mailer.rs        SMTP mailer + dev LogMailer
│   ├── user_limits.rs   shared per-user rate limits and socket caps in Redis
│   ├── shutdown.rs      graceful shutdown signal + live socket tracking
│   └── middleware/
│       ├── auth.rs      AuthUser extractor (Bearer access token)
│       ├── http_metrics.rs
│       └── rate_limit.rs
└── features/
    ├── attachments/     chunked uploads, S3 presigned downloads, cleanup
    ├── auth/            register, login, refresh, logout, password reset, sessions
    ├── bots/            bot records, API keys, adding bots to servers, /bot/* for bots
    ├── calls/           call signaling, Share Play authorization, NATS media client
    ├── conversations/   1:1 DMs, group DMs (3 to 5), read states
    ├── embeds/          Redis-cached link preview fetching (/embeds/preview)
    ├── friends/         requests, accept/decline, remove (see friends.md)
    ├── gateway/         Protobuf WebSocket server and frame dispatcher
    ├── health/          /health and Prometheus /metrics
    ├── messages/        DM/group messages, replies, edits, deletes, reactions
    ├── presence/        online/idle/DND/invisible + manual game activity
    ├── safety/          user blocks and account/message reports
    ├── servers/         hub-hosted community servers, text channels, roles, invites, bans
    ├── settings/        notification preferences, conversation mutes, presence prefs
    ├── typing/          ephemeral typing indicators
    └── users/           /me, profiles, avatars, banners, /users/search
```

Inside each feature folder:

| File | Responsibility |
| --- | --- |
| `mod.rs` | Exposes `routes()` for the feature |
| `controller.rs` | HTTP in/out only: parse input, call the service, return JSON |
| `service.rs` | Business logic (no SQL, no HTTP) |
| `repository.rs` | Data access trait + Postgres or ScyllaDB implementation |
| `dto.rs` | Request and response JSON types |
| `models.rs` | Domain structs |

## Layers

```mermaid
flowchart LR
    C["controller / gateway"] --> S["service"]
    S --> R["repository trait"]
    S --> X["client trait (e.g. S3FileStore, MediaClient)"]
    R --> DB["Postgres / ScyllaDB / Redis"]
    X --> EXT["MinIO / NATS"]
```

## Rules

1. **Controllers** never touch databases or external clients directly; they call one service method.
2. **Services** depend on **traits** (`Arc<dyn UserRepo>`), not concrete database types.
3. **Repositories** return `RepoError` (for example `Conflict` on unique violations), never HTTP status codes.
4. Each feature owns its **models and DTOs**. Share across features only through `common/` or feature traits, never by querying another feature's tables directly.
5. Wire everything once in `app.rs`.
6. **Never log secrets.** Request types containing passwords or tokens implement `Debug` with `<redacted>`.

## Adding a feature

1. Create `features/<name>/` with the files above.
2. Add a SQL migration in `services/api/migrations/` (or CQL in `services/api/scylla/`) if needed.
3. Expose `routes()` and mount it in `app.rs`.
4. Unit-test the service with in-memory fake repos, and add integration coverage in `services/api/tests/integration/`.

## Shutdown and limits

- **Graceful shutdown (`main.rs`, `common/shutdown.rs`):** On SIGTERM or Ctrl-C, `axum::serve` stops accepting new connections and drains in-flight HTTP requests. `Shutdown::trigger()` notifies active WebSocket sessions over a Tokio `watch` channel to close with code `1012` so clients reconnect. Each socket holds a `SocketGuard`, and `main` waits up to 10 seconds for all sockets to finish.
- **Body size:** Standard JSON extractors cap requests at 1 MiB. Attachment chunks and avatar or banner uploads can be up to 8 MiB each. `ATTACHMENT_MAX_BYTES` limits the whole file.
- **Rate limits:** In-memory per-instance limits live in `middleware/rate_limit.rs`. Shared per-user limits live in `user_limits.rs` using atomic Redis Lua scripts; HTTP returns `429` with `Retry-After`, and WebSocket returns `error { code: "rate_limited", retry_after_ms }`.

## Testing

| Kind | Location | Needs Docker? | Command |
| --- | --- | --- | --- |
| Unit | `#[cfg(test)]` in `src/` | No | `cargo test -p api` |
| Integration | `services/api/tests/integration/` | Yes | `cargo test -p api --test integration -- --ignored` |
| Load (WS) | `tools/loadtest/` | Yes | `scripts/loadtest.sh` |

Start local dependencies first:

```sh
docker compose -f infra/docker-compose.yml up -d postgres scylla nats redis minio
```

### Integration tests

- Marked `#[ignore]` so plain `cargo test` stays fast without Docker.
- `--ignored` boots the real router in-process on a random port against real Postgres, ScyllaDB, NATS, Redis, and MinIO.
- Each run creates an isolated Postgres database and ScyllaDB keyspace (`api_it_<unix>_<rand>`) and cleans up leftovers older than 1 hour.
- Rate limits stay enabled. Users are seeded directly into Postgres with a throwaway signing key to avoid registration rate limits.
- Overrides: `IT_DATABASE_URL`, `SCYLLA_NODES`, `NATS_URL`, `REDIS_URL`, `S3_ENDPOINT`.
- CI runs this suite in the `integration` job (`.github/workflows/ci.yml`).

### Load tests

- **Rust WebSocket load test:** `scripts/loadtest.sh` builds `api` and `loadtest` in release mode, resets a separate `loadtest` DB/keyspace, starts an isolated API on port `7171` (`RATE_LIMITS=off`), runs stepped socket counts (default `100,250,500,1000`), prints p50/p95/p99 latencies and failure rates, and reports the first step above 1% error or 1s p99 ack. Configurable via `LT_STEPS`, `LT_MESSAGES`, `LT_PORT`.
- **k6 load tests (`tools/loadtest/`):** Exercises registration, HTTP reads, and WebSocket chat against an isolated Compose stack on port `7200`:

```sh
cp infra/loadtest/.env.example infra/loadtest/.env
# Set MEDIA_IP to the test host's LAN IP in that file
docker compose -p discord2-loadtest -f infra/prod/compose.yml -f infra/loadtest/compose.yml --env-file infra/loadtest/.env up -d --build
pnpm --filter loadtest build
pnpm --filter loadtest typecheck
k6 run tools/loadtest/dist/seed.js
k6 run tools/loadtest/dist/http.js
k6 run tools/loadtest/dist/ws.js
```

Wait for `http://127.0.0.1:7200/health` before seeding. Adjust `cpuset` in the override if your host lacks cores 2 and 3. Stop the stack with `down` in place of `up -d --build`.

For a local SFU loopback harness against a running `services/media`, run `cargo run -p media --example fake_call -- 2 10`.
