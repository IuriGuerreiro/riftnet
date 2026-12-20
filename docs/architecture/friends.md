# Friends

## In plain terms

Friendships let two Riftnet users connect and see each other's online status and manual game activity. Sending a friend request, accepting, declining, or removing a friend happens over standard HTTP routes, and the server pushes live updates to both people's devices over WebSocket.

Note: Anyone can still open a 1-on-1 DM with you or add you to a group DM by username, unless one of you blocked the other. A "who can DM me" privacy setting is planned for later.

## Technical details

Code: `services/api/src/features/friends/`.

### Storage (Postgres)

One table, `friendships` (`0003_friends.sql`), stores one row per pair of users:

| Column | Meaning |
| --- | --- |
| `user_low` | Smaller user ID of the pair |
| `user_high` | Larger user ID |
| `requester_id` | User who sent the request |
| `status` | `pending` or `accepted` |
| `created_at` | Request timestamp |
| `accepted_at` | Acceptance timestamp |

- `PRIMARY KEY (user_low, user_high)` with `CHECK (user_low < user_high)` prevents duplicate rows and self-friending even under concurrent requests.
- Decline, cancel, and remove delete the row directly.

### HTTP routes

All routes require `Authorization: Bearer <access_token>`. User IDs are JSON strings.

| Route | Action | Errors |
| --- | --- | --- |
| `GET /friends` | Returns `{ friends, incoming, outgoing }` | |
| `POST /friends/requests {username}` | Sends a request (or accepts if they already requested you). Asking again, or asking a friend, changes nothing | `user_not_found`, `cannot_friend_self`, `friend_request_failed` (blocked), `too_many_pending`, `rate_limited` |
| `POST /friends/requests/{user_id}/accept` | Accepts an incoming request | `404` if none pending |
| `DELETE /friends/requests/{user_id}` | Declines incoming or cancels outgoing request. Fine to repeat | `404` if you are already friends |
| `DELETE /friends/{user_id}` | Removes a friend. Fine to repeat | `404` if the request is still pending |

Each entry returns `{ user, state: "friend" | "incoming" | "outgoing", since }`.

### Live updates and limits

- Every change saves to Postgres first, then pushes `FriendUpdated { user, state }` (Envelope field `61`, `id = 0`) to both users across all devices via NATS `user.<id>`. Clients also reload `GET /friends` on reconnect.
- Rate limits: **20 requests/hour** per user (in-memory) plus **10 requests/min** per user (Redis).
- Cap: **100 pending outgoing** requests per user.

### Testing

- Unit: `cargo test -p api friends`
- End to end: `API_HTTP=http://127.0.0.1:7100 pnpm --filter mock smoke:friends`
