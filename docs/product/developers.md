# Developers, SDKs, and plugins

## In plain terms

**What ships today:** The API includes basic endpoints for creating bot accounts, managing bot API keys, and looking up bot identity (`GET/POST /bots`, `GET/POST /bots/{bot_id}/keys`, `DELETE /bots/{bot_id}/keys/{key_id}`, `GET /bot/me` in [services/api/src/features/bots/mod.rs](../../services/api/src/features/bots/mod.rs)). You can manage bots and keys in **Settings → Developers → Bots** (see the [bots guide](../features/bots.md) for screenshots). Every bot is also a user (`users.is_bot`), with the same ID, and its name is the user's display name. Owners can list a bot's servers (`GET /bots/{bot_id}/servers`), add it to servers they own (`PUT /bots/{bot_id}/servers/{server_id}`), and remove it (`DELETE` on the same path).

**Bot connection:** A bot signs in to the normal WebSocket (`/ws`) by sending its API key as the access token. It receives messages from every channel it can see, and can only ping, send channel messages, read channel history, and join or leave a call its owner added it to. Other requests answer `not_for_bots`. Over HTTP a key opens `GET /bot/me`, `GET /bot/servers`, and `GET /bot/servers/{server_id}/channels`. Revoking a key disconnects the bot right away, or within 30 seconds if that notice is lost. A person can have 25 bots, and each bot 10 working keys.

**SDK:** [The bot SDK](../features/bot-sdk.md) (`@riftnet/bot`, in `libs/bot-sdk`) wraps all of this for TypeScript and JavaScript, with commands and automatic reconnects. It is not on npm yet. There are no slash commands, direct messages, or message editing for bots yet.

**What is proposed below:** Official multi-language SDKs, sandboxed WASM plugins running inside community nodes, and a community marketplace are future ideas, not shipped features.

## Proposed SDKs

- Public `.proto` and OpenAPI specs so anyone can generate typed clients in any language.
- Shared Rust core with bindings via `napi-rs` (Node), `pyo3` (Python), `uniffi` (mobile), WASM, and C FFI.

## Proposed WASM plugins

- Run plugins directly inside community nodes, sandboxed with `wasmtime`, so bot authors do not need to pay for separate hosting.
- Ideas under exploration: visual no-code bot builder, community plugin marketplace, local `cli dev` mode, and theme plugins.

## Open questions

- Which APIs a sandboxed plugin may call, and CPU/memory/network quotas.
- Security boundaries for custom CSS/themes (preventing phishing or data leaks via external URLs).
