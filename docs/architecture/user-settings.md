# User settings API

## In plain terms

Account-level preferences (which notification categories are enabled, which chats are muted, and your chosen Online/Idle/Do not disturb/Invisible presence) are saved on the server so they follow you across devices. Device-only settings (popup privacy level, desktop alert toggle, and sound) stay on each individual device.

## Technical details

All endpoints require Bearer authentication and act only on the authenticated user.

| Method | Path | Body / response |
| --- | --- | --- |
| `GET` | `/me/settings/notifications` | `{ messages, incoming_calls, friend_requests, friend_activity }` |
| `PATCH` | `/me/settings/notifications` | Partial boolean update; returns all four fields |
| `GET` | `/me/settings/notifications/conversations/{id}` | `{ muted }` |
| `PUT` | `/me/settings/notifications/conversations/{id}` | `{ muted: boolean }` |
| `GET` | `/me/settings/presence` | `{ presence }` |
| `PUT` | `/me/settings/presence` | `{ presence: "online" \| "idle" \| "do_not_disturb" \| "invisible" }` |

### Rules and reliability

- Notification categories default to `true`, and conversations default to unmuted. `PATCH` updates are atomic and reject unknown fields or invalid types.
- Conversation mutes require active membership (`404` otherwise) and persist until unmuted. All settings stay private and are omitted from public profiles.
- Presence preferences persist in Postgres with a version counter and cache in Redis separately from expiring socket keys. One Lua script combines saved preference and socket state so stale cache fills cannot overwrite newer versions.
- Presence updates run in a task detached from HTTP request cancellation: Postgres writes the preference and a pending announcement in one transaction, and a 5-second background recovery loop retries Redis/NATS delivery if either fails.
- Monotonic Redis revisions prevent delayed `online` pushes from overriding newer `invisible` updates.

### Testing

```sh
cargo test --locked -p api --lib features::presence -- --include-ignored
cargo test --locked -p api --test integration settings:: -- --ignored
```
