# Developers, SDKs, and plugins

## In plain terms

**What ships today:** The API includes basic endpoints for creating bot accounts, managing bot API keys, and looking up bot identity (`GET/POST /bots`, `GET/POST /bots/{bot_id}/keys`, `DELETE /bots/{bot_id}/keys/{key_id}`, `GET /bot/me` in [services/api/src/features/bots/mod.rs](../../services/api/src/features/bots/mod.rs)). You can manage bots and keys in **Settings → Developers → Bots**. Every bot is also a user (`users.is_bot`), with the same ID, and its name is the user's display name. There is no bot gateway, event stream, slash-command system, or shipped SDK yet (`libs/client-core` is currently a placeholder).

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
