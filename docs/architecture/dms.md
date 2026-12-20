# Direct messages and group DMs

## In plain terms

Direct messages and group DMs (3 to 5 people) live on the main Riftnet hub so messages arrive even when the other person is offline. Conversations are sorted by most recent message, unread badges stay private (no "seen" receipts are sent to anyone else), and edits or deletes sync cleanly when you reconnect.

Messages are currently stored as plain text (protected by TLS in transit), with the wire format already using opaque bytes so end-to-end encryption (MLS) can be added later without redesigning the database.

## Technical details

Code: `services/api/src/features/conversations/` and `services/api/src/features/messages/`. Schema: `services/api/scylla/*.cql`.

### ScyllaDB tables

ScyllaDB has no joins or `UNIQUE` constraints, so each query pattern has its own table:

| Table | Key | Purpose |
| --- | --- | --- |
| `conversations` | `id` | Kind (DM or group), members, `last_seq`, `last_message_at` |
| `conversations_by_user` | `user_id` -> conversation IDs | User's DM/group list |
| `dm_keys` | `"<small_id>:<big_id>"` | Ensures at most one 1:1 DM per pair of users |
| `messages` | `(conversation_id, bucket)`, `id` DESC | Message history in ~10-day buckets |
| `message_nonces` | `(conversation_id, author_id, nonce)` | Deduplicates retries (24h TTL) |
| `message_changes` | `conversation_id`, `seq` ASC | Tracks edits, deletes, and reactions for reconnect sync |
| `message_reactions` | `(conversation_id, message_id)`, `emoji`, `user_id` | Emoji reactions, one row per person and emoji |
| `deleted_messages` | `conversation_id`, `id` | Prevents a late send retry from reviving a deleted message (24h TTL) |
| `read_states` | `user_id`, `conversation_id` | Private `last_read_seq` per user |
| `group_nonces` | `(user_id, nonce)` | Deduplicates `create_group` retries (24h TTL) |

The keyspace keeps Scylla tablets disabled because Scylla 2025 tablets do not support lightweight transactions (LWT).

### Nonces, IDs, and sequence numbers

Every message carries three identifiers:

| Field | Created by | Job |
| --- | --- | --- |
| `nonce` | Client (`crypto.randomUUID()`) | Matches the optimistic bubble to `message_ack` and deduplicates network retries |
| `id` | Server (Snowflake) | Time ordering and backward history paging (`before_id`) |
| `seq` | Server (LWT counter per conversation) | Gap detection and reconnect catch-up (`sync { after_seq }`) |

```mermaid
sequenceDiagram
    participant App
    participant API as api
    participant S as ScyllaDB
    App->>API: send_message {conv, content, nonce}
    API->>API: validate (non-empty, <= 8 KB, member, not blocked)
    API->>S: INSERT message_nonces IF NOT EXISTS
    alt nonce already seen
        API-->>App: message_ack (existing message)
    else new message
        API->>S: UPDATE last_seq = N+1 IF last_seq = N
        API->>S: INSERT messages
        API-->>App: message_ack {nonce, message}
    end
```

### Live delivery (NATS)

- After WebSocket auth, every socket subscribes to `user.<user_id>`.
- After saving to ScyllaDB, the API publishes the encoded `message_created` Envelope to `user.<id>` for every member. Using per-user subjects means new DMs need no extra subscriptions and all of a user's devices stay in sync.
- The sender's own socket receives the push too and ignores it because it already applied `message_ack`.

### Edit and delete

- Only the author can edit or delete (`not_your_message`).
- Delete is a **hard delete**: the message row and its reactions are removed, and a `deleted_messages` tombstone prevents a late retry from re-inserting it.
- Both edits and deletes consume a conversation `seq` and write a `message_changes` row so offline clients learn about them during `sync`.
- Known gaps to improve later: `message_changes` is currently one unbucketed partition per conversation, and concurrent writes can briefly commit out of `seq` order without a watermark.

### List order and unread counts

- **Sorting:** `conversations.last_message_at` updates atomically when a new message takes its `seq` (edits and deletes do not bump it). `list_conversations` sorts newest first in the API (up to 200 conversations per user).
- **Unread state:** `mark_read` moves `read_states.last_read_seq` forward only and clamps to `last_seq`.
- **Unread count:** Counted from real messages after `last_read_seq` (ignoring edit/delete seqs), capped at 10 (displayed as `9+`).
- **Privacy:** Read state is only returned to its owner and pushed only to the owner's own sockets. No "seen" status is exposed to other users.

### Idempotent retries

| Action | Retry behavior |
| --- | --- |
| `send_message` | Same message returned via `nonce` |
| `create_group` | Same group returned via `nonce` |
| `add_member` | Already a member -> current group, no duplicate push |
| `leave_group` | Already left -> `Ok` |
| `rename_group` | Same name -> same result |
| `friends` request / accept / decline / remove | Safe to repeat with no duplicate push |

### Typing indicators

- Ephemeral (never stored in a database, handled in `features/typing`).
- Client sends `start_typing { conversation_id }` with `id = 0` at most once every 3 seconds; server enforces a 10 per 10s spam guard and 1 per 3s per-conversation throttle, then pushes `typing_started` to other members.
- Client displays the indicator for 8 seconds or until `message_created` arrives from that user.

### Future plan: end-to-end encryption for text (not shipped)

The schema keeps the door open for **MLS (RFC 9420)** via `openmls`:

- `content` is already opaque `bytes`, and `Message` carries an `encryption` enum (`ENCRYPTION_NONE` today, `ENCRYPTION_MLS` reserved).
- Accounts already track devices (`device_id`).
- When implemented, the hub will store only ciphertext and prekeys, and search will run client-side.
