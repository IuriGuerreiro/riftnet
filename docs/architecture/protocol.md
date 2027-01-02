# Protocol

## In plain terms

Riftnet uses two communication channels:

- **HTTP and WebSocket (data):** Handles logging in, sending messages, managing friends and servers, and setting up calls. Standard requests use normal HTTP + JSON; live chat, typing, presence, and call signaling ride a single binary WebSocket connection using Protocol Buffers (Protobuf).
- **WebRTC (media):** Carries live voice, screen-share video, laser pointer coordinates, and Share Play input over UDP to the media server.

Using Protobuf for the WebSocket gives both Rust and TypeScript one shared schema in `proto/` so the compiler catches mismatches immediately.

## Technical details

### Why Protobuf for WebSockets

- Compact binary encoding with low CPU overhead.
- Single `.proto` source of truth in `proto/v1/` generates both Rust (`prost`) and TypeScript (`@bufbuild/protobuf`) types.
- Safe forward/backward evolution by adding new field numbers and never reusing old ones.

### HTTP vs WebSocket split

- **HTTP + JSON:** Request/reply operations that do not need server pushes: `/auth/*`, `/me`, `/me/username`, `/me/avatar`, `/me/banner`, `/me/settings/*`, `/users/*`, `/friends/*`, `/blocks/*`, `/reports`, `/servers/*`, `/attachments/*`, `/embeds/preview`, `/bots/*`, `/bot/*`, `/health`, and `/metrics`.
- **WebSocket (`/ws`):** Live messaging, reconnect sync, server pushes (`message_created`, `presence_updated`, `friend_updated`, `call_incoming`, etc.), typing indicators, and call signaling. After the HTTP `101` upgrade, every message is a binary Protobuf `Envelope` dispatched by its `oneof` payload in `services/api/src/features/gateway/handlers.rs`.

### Selected user-search endpoint

`GET /users/search?q=<prefix>&limit=20` performs a case-insensitive username prefix search (1 to 32 chars, letters/digits/`_`/`.`, default limit 20, max 50). Excludes the caller and users without a username, never returns emails, and is rate-limited to 30 requests per 10 seconds per user.

### Envelope framing

Defined in `proto/v1/envelope.proto`:

- Every WebSocket frame is one binary `Envelope { id, payload }`.
- **Request -> reply:** The client assigns a nonzero `id` (1, 2, 3...); the server replies with the same `id`.
- **Server push:** `id = 0` (live events such as `message_created` or `call_incoming`).
- **Errors:** `error { code, message, retry_after_ms }` carrying the request's `id`. `retry_after_ms` is set for `rate_limited`.

### Connecting and session lifecycle

```mermaid
sequenceDiagram
    participant App
    participant API as api
    App->>API: POST /auth/login -> access token (HTTP)
    App->>API: GET /ws (Upgrade: websocket)
    API-->>App: 101 Switching Protocols
    App->>API: {id: 1, authenticate {access_token}}
    alt token valid
        API-->>App: {id: 1, auth_ok {user}}
    else bad token / wrong first frame / 10s timeout
        API-->>App: {id: 0, error {code}}
        API-->>App: close 4001
    end
```

- Because browsers cannot attach custom headers to WebSockets, the first frame must be `authenticate`.
- **Bots** send their API key (`rift_bot_...`) as the `access_token`. They can only `ping`, `send_channel_message`, and `get_channel_history`. Other requests answer `not_for_bots`. See [Bots and API keys](../features/bots.md).
- **Re-auth:** Before the 15-minute access token expires (~25s early), the client sends `authenticate` again on the open socket for the same user and device.
- **Revocation:** On connect, the socket subscribes to NATS `device.<device_id>.revoked` and checks `devices.revoked_at` in Postgres. Logging out or revoking the device closes the socket with `4003`.

Close codes (preceded by `{id: 0, error {code}}`):

| Code | Reason | When | Client action |
| --- | --- | --- | --- |
| `4001` | `invalid_token`, `not_authenticated`, `auth_timeout`, `bad_frame`, or `unavailable` | Bad, missing, or late `authenticate` | Stop and surface error |
| `4002` | `token_expired` | Access token expired without re-auth | Refresh token and reconnect |
| `4003` | `session_revoked` | Device logged out or revoked | Clear session, go to `/login` |
| `1011` | `unavailable` | Could not check revocation (DB down) | Reconnect with backoff |
| `1012` | `server_restarting` | Graceful server shutdown / deploy | Reconnect with backoff |
| `1008` | `too_many_sockets` | User already has 10 open sockets | Reconnect with backoff |
| other | network drop | Connection lost | Reconnect with backoff (1s, 2s, 4s... max 30s) |

### Heartbeat, frame size, and rate limits

- **Heartbeat:** Server sends a WebSocket ping every 30s and drops the socket after more than 75s of silence.
- **Max frame size:** 64 KiB. Larger frames close the socket.
- **Sockets per user:** Max 10 concurrent sockets, tracked in Redis (`ws:slots:<user_id>`, 90s TTL).
- **Distributed per-user rate limits (Redis, fixed window):**

| Rule | Limit | Applies to |
| --- | --- | --- |
| `send_message` | 10 / 10s | `send_message` |
| `group_change` | 20 / 1 min | `create_group`, `add_member`, `leave_group`, `rename_group` |
| `friend_request` | 10 / 1 min | `POST /friends/requests` (in addition to 20/hour limit) |
| `p2p_signal` | 30 / 1 min | `call_p2p_signal` |
| `call_watch` | 90 / 1 min | `call_watch` |
| `report` | 10 / 1 hour | `POST /reports` |

If Redis is unavailable, the server logs a warning and lets the request or socket through.

### WebSocket frame map

| Client sends | Server reply / push | Notes |
| --- | --- | --- |
| `authenticate {access_token}` | `auth_ok {user}` | First frame, and again to renew |
| `ping` | `pong` | |
| `open_dm {username}` | `conversation` | Creates 1:1 DM if needed |
| `list_conversations` | `conversations` | Sorted by latest activity, with private unread counts |
| `mark_read {conversation_id, seq}` | `read_state_updated` | Moves forward only; pushed only to your own sockets |
| `create_group` / `add_member` / `leave_group` / `rename_group` | `conversation` | Idempotent retries (`nonce` on create) |
| `send_message` / `edit_message` / `delete_message` | `message_ack` / `edit_message_ack` / `delete_message_ack` | DMs and group DMs |
| `get_history` / `sync` | `history` / `sync_result` | Paging (`before_id`) and reconnect catch-up (`after_seq`) |
| `add_reaction` / `remove_reaction` / `get_reactors` | `reaction_ack` / `reactors` | Unicode emoji reactions on DM/group messages |
| `send_channel_message` / `get_channel_history` | `channel_message` / `channel_history` | Hub-hosted server text channels |
| `edit_channel_message` / `delete_channel_message` | `channel_message_updated` / `channel_message_deleted` | Author only |
| `add_channel_reaction` / `remove_channel_reaction` / `get_channel_reactors` | `channel_reaction_updated` / `reactors` | Unicode emoji reactions on channel messages |
| `start_typing` (id 0) | none | Fire-and-forget; server pushes `typing_started` |
| `set_idle` / `get_presence` | `pong` / `presences` | Presence updates (`presence_updated` push) |
| `set_activity` / `get_activities` | `pong` / `activities` | Manual game/stream labels |
| `call_start` / `call_accept` / `call_decline` / `call_join` / `call_screen_share` / `call_leave` / `call_control` / `call_watch` / `call_p2p` / `call_p2p_signal` / `join_friend_call` | `call_result` / `call_joined` | Call signaling, screen share, Share Play, Watch Together, and peer-to-peer |
| Server pushes (`id = 0`) | `message_created`, `message_updated`, `message_deleted`, `reaction_updated`, `conversation_updated`, `read_state_updated`, `channel_message`, `channel_message_updated`, `channel_message_deleted`, `channel_reaction_updated`, `server_removed`, `friend_updated`, `user_updated`, `block_updated`, `typing_started`, `presence_updated`, `call_incoming`, `call_updated`, `call_ended`, `call_p2p_signal` | Delivered over NATS `user.<id>` |

### Event sync on reconnect

- Each message, edit, delete, or reaction change in a DM/group increments the conversation's `seq`.
- On reconnect, the client sends `sync { conversation_id, after_seq }` and receives up to 200 missed events (`messages`, `edited`, `deleted_ids`, `last_seq`).
- If more than 200 events were missed, `complete` is `false`: the client keeps the newest 200 and loads older messages via `get_history`.

### Versioning

- Protobuf rules: only add new fields; never change or reuse field numbers (field numbers are the wire identifiers).
- Test WebSocket framing end to end with `pnpm --filter mock smoke:ws` against a running API and stack.
