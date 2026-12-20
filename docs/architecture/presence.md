# Presence and gaming activity

## In plain terms

Presence shows who is **Online**, **Idle**, **Do not disturb**, or **Offline**. Your chosen status syncs across all your devices (for example, choosing **Invisible** makes you appear offline everywhere). Only accepted friends and people in your DMs or groups can see your presence.

Gaming activity is separate and completely opt-in: you type a game or stream label manually (Riftnet never scans running programs on your PC), and only accepted friends can see it. If you share your screen in a call, your status switches automatically from "Playing" to "Streaming", and friends who belong to that chat can click **Join call**.

## Technical details

### Presence rules and Redis storage

| Visible state | When |
| --- | --- |
| `online` | At least one active socket is not idle (and preference is `online`) |
| `idle` | Every active socket is idle (5 min without input or hidden window), or preference is `idle` |
| `do_not_disturb` | At least one active socket and preference is `do_not_disturb` |
| `offline` | No active socket, or preference is `invisible` |

- **Socket state:** Redis hash `presence:<user_id>` maps `connection_id -> "<expires_at_ms>:<idle 0|1>"`.
- **Saved preference:** Persisted in Postgres (see [user-settings.md](user-settings.md)) and cached in `presence-preference:<user_id>` with a version and monotonic event revision.
- **Atomic updates:** One Redis Lua script cleans expired sockets, applies changes, combines the saved preference, and returns before/after status so concurrent logins emit one push.
- **Heartbeats:** Server pings every 30s, refreshes the 90s Redis TTL, and drops silent sockets after 75s. If an API server crashes, its sockets age out after 90s.
- **Revisions:** Snapshots and `PresenceUpdated` pushes carry monotonic revisions so clients ignore out-of-order updates.

### Protocol frames

| Client sends | Reply / push | Notes |
| --- | --- | --- |
| `SetIdle {idle}` | `Pong` | Applies to this socket only |
| `GetPresence {user_ids}` | `Presences` | Max 200 IDs; filters to friends + shared DM/group members |
| Server push (`id = 0`) | `PresenceUpdated {user_id, status}` | Pushed via NATS on real state transitions |

### Manual gaming activity

- `SetActivity {label}` sets or clears (empty string) a UTF-8 label up to 100 bytes (no control characters) for the current connection. Stored in Redis `activity:<user_id>` and cleaned up alongside socket presence.
- `GetActivities {user_ids}` (max 200 IDs) returns activity only for accepted friends whose visible presence is not `offline`/`invisible`.
- **Streaming derivation:** The server derives `Streaming` from that connection's active screen-share state; clients cannot spoof it with a label. When multiple devices publish activity, a streaming connection wins.
- **Client polling:** Refreshes every 10 seconds and clears stale cached activity 20 seconds after the last successful read, on disconnect, or on friendship changes.
- **`JoinFriendCall {friend_id, sdp_offer}`:** Verifies accepted friendship, active friend participation, and conversation membership before returning `CallJoined`. Activity reads expose only a boolean `joinable` flag, never private call IDs.
- Automatic process/game detection is not implemented on any platform.

### Testing

- Unit: `cargo test -p api presence`
- Redis Lua script: `cargo test -p api --lib presence -- --ignored`
- End to end: `API_HTTP=http://127.0.0.1:7100 pnpm --filter mock smoke:presence`
