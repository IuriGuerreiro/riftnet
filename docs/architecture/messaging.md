# Messaging

## In plain terms

When you send a message in a DM or group DM, the app sends it over your WebSocket connection, the server saves it to ScyllaDB, confirms it back to you, and pushes it live through NATS to everyone else in the conversation. DMs and groups support Markdown formatting, replies, edits, hard deletes, Unicode emoji reactions, file attachments, and inline previews for supported video/social links.

Community server text channels support the same message features. They use their own WebSocket requests, check channel access on every action, and push to everyone who can see the channel.

## Technical details

### Sending a DM or group message

```mermaid
sequenceDiagram
    autonumber
    participant A as Alice (client)
    participant G1 as API 1
    participant DB as ScyllaDB
    participant BUS as NATS
    participant G2 as API 2
    participant B as Bob (client)
    A->>G1: SendMessage {conversation, content, nonce}
    G1->>G1: check membership, blocks, rate limit + Snowflake ID
    G1->>DB: claim nonce + allocate seq + save message
    G1-->>A: MessageAck {nonce, message}
    G1->>BUS: publish to user.<member_id>
    BUS->>G2: deliver
    G2-->>B: MessageCreated
```

1. The client attaches a random `nonce` so retries never create duplicates and optimistic bubbles match the server's acknowledgment.
2. The API validates membership, block status, message size (up to 8 KB), and rate limits, then generates a time-ordered Snowflake ID.
3. The server saves the message to ScyllaDB before publishing to NATS. If NATS delivery fails, the message is still durable and recipients pick it up via `sync` or `get_history`.

### Replies (DMs and group DMs)

- `SendMessage.reply_to` stores the target message ID (`0` if not a reply).
- The API verifies the target exists in the same conversation (`bad_reply` otherwise) and stores only the ID (`messages.reply_to`), not a copied text snippet.
- If the original message was deleted, the client shows "Original deleted". Clicking a quote that is not loaded yet pages backward through history (up to 20 pages) and scrolls to it.

### Emoji reactions (DMs and group DMs)

- Requests: `AddReaction`, `RemoveReaction` -> `ReactionAck` (updated reactions + `seq`), and `GetReactors` -> up to 100 user IDs.
- Push: `ReactionUpdated` with absolute counts so duplicate delivery is safe.
- Storage: ScyllaDB `message_reactions` partitioned by `(conversation_id, message_id)` with LWT (`IF NOT EXISTS` / `IF EXISTS`). Deleting a message also deletes its reactions.
- Limits: Unicode emoji only (max 32 bytes, no letters/digits/spaces), max 20 unique emojis per message (`too_many_reactions`), and max 10 reaction changes per 10 seconds per user. Custom emoji are not implemented yet.

### Markdown and media embeds

- **Markdown:** Rendered client-side for DM and group messages while storing the raw text on the server (keeping the path clean for future end-to-end encryption). Supports bold, italic, strikethrough, inline code, fenced code blocks (with copy button and on-demand syntax highlighting via `highlight.js`/`lowlight`), quotes, ordered/unordered lists, spoilers, and HTTP(S) links (`noreferrer noopener`). Raw HTML tags and Markdown images render as plain text.
- **Media embeds:** Unlike generic link unfurling, Riftnet supports explicit media previews for **YouTube, TikTok, Instagram, Bilibili, X, and Streamable** (up to 3 embeds per message). The client calls `GET /embeds/preview` (`services/api/src/features/embeds/`), which validates strict URL patterns, fetches metadata server-side, and caches results in Redis.

### Server channel messages

- Hub-hosted community servers (`services/api/src/features/servers/channel_service.rs`) use `SendChannelMessage`, `EditChannelMessage`, `DeleteChannelMessage`, `AddChannelReaction`, `RemoveChannelReaction`, `GetChannelReactors`, and `GetChannelHistory`.
- **Access:** Every request needs to see the channel (`channel_not_found` otherwise). Sending, editing, adding a reaction, and uploading also need permission to post (`channel_read_only`). Deleting your own message or removing your own reaction only needs view access. Only the author can edit or delete.
- **Live updates:** The reply to a change is the same event that viewers get as a push: `ChannelMessage`, `ChannelMessageUpdated`, `ChannelMessageDeleted`, or `ChannelReactionUpdated`.
- **Reconnects:** Channels have no `seq` or `sync`. The client loads the history again and lays the changes it saw on the current connection over it (`client/src/stores/channelLive.ts`).
- **Attachments:** Uploads use the channel ID as `conversation_id`. Downloads and previews check channel access each time a link is requested.
- Typing indicators and reporting a single message are not implemented for server channels yet.

### Order, unread counts, and retries

See [dms.md](dms.md#list-order-and-unread-counts) for conversation sorting, private unread counters, and idempotency rules.

### Node profiles (planned for self-hosted nodes)

The hub runs ScyllaDB + NATS from day one because all DMs live there. When independent self-hosted community nodes are built, the storage and fan-out traits are planned to support three profiles:

| Profile | Target size | MessageStore | EventBus | Gateways |
| --- | --- | --- | --- | --- |
| Small | Personal / friends (~50) | SQLite | In memory | 1 |
| Medium | Self-hosted (~5k) | Postgres | In memory | 1 |
| Big | Hosted / large communities | ScyllaDB | NATS | 2+ behind load balancer |

### Open questions

- Message threads, pins, and full-text message search (for future E2E DMs, search must run client-side).
- Online migration between node storage profiles without downtime.
