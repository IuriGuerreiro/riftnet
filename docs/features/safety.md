# Blocking and reporting

## How it works

You can block any user to cut off DMs, calls, friend requests, and presence updates in both directions, and you can report accounts or specific messages for abuse. Open a person's profile card or DM profile panel and choose **More** (`...`) to find **Block** and **Report**. To report one message, open that message's menu and choose **Report message**.

![The More menu on a profile, with Block and Report](images/safety/1-profile-more-menu.png)

## What blocking does

- Ends any friendship or pending friend request between both accounts, and blocks new friend requests in either direction.
- Stops new DMs, and prevents sending, editing, reacting, uploading, or starting/joining calls in an existing DM. Any active or ringing DM call ends immediately.
- Stops either person from adding the other to a new group DM. Existing shared groups continue working.
- In DMs, shared groups, and server channels, the blocked person's messages collapse to **Blocked message · Show**, and reply quotes show "Blocked message".
- Stops presence, activity, typing, and profile updates both ways (both sides see the other as offline).
- Does not notify the blocked user. Their DM sends fail with "your message could not be delivered", and friend requests fail with a generic error.

View and unblock people under **Blocked** at the bottom of the **Friends** tab, or via the **Unblock** bar in their DM.

| Confirm before blocking | DM with a blocked person |
| --- | --- |
| ![Block confirmation dialog](images/safety/2-block-confirm.png) | ![Blocked DM with collapsed messages and the Unblock bar](images/safety/3-blocked-dm.png) |
| **Blocked message in a group** | **Blocked list in the Friends tab** |
| ![A blocked user's message collapsed in a group](images/safety/4-blocked-message-in-group.png) | ![Blocked section in the Friends tab](images/safety/5-blocked-list.png) |

## What reporting does

A report records a reason (`spam`, `harassment`, or `other`), an optional note (up to 1,000 characters), and the reported message if one was selected. The reported user is not notified. You can also block them in the same dialog.

The API rejects message reports unless the reporter can see that message and the reported user authored it.

| Report a message | Report dialog (here for an account) | After sending |
| --- | --- | --- |
| ![Message menu with Report message](images/safety/6-report-message-menu.png) | ![Report dialog with reason, note and Also block](images/safety/7-report-dialog.png) | ![Thank-you screen after a report](images/safety/8-report-sent.png) |

There is no moderation review UI yet. Operators inspect reports directly in Postgres:

```sql
SELECT r.created_at, r.reason, r.note, reporter.username AS reporter, target.username AS target,
       r.conversation_id, r.message_id
FROM user_reports r
JOIN users reporter ON reporter.id = r.reporter_id
JOIN users target ON target.id = r.target_id
ORDER BY r.created_at DESC;
```

## Technical details (API)

| Method and path | Behavior |
| --- | --- |
| `GET /blocks` | Lists users you blocked, newest first |
| `PUT /blocks/{user_id}` | Blocks the user (idempotent; 30/min limit) |
| `DELETE /blocks/{user_id}` | Unblocks the user (idempotent; shares the 30/min limit) |
| `POST /reports` | `{ user_id, reason, note?, conversation_id?, message_id?, block? }` (10/hour limit) |

A `BlockUpdated` WebSocket push goes only to the blocker's own devices so other sessions update immediately.

## Verify blocking

Use two accounts, A and B, that are friends and share a DM.

1. As B, open A's profile, choose **More -> Block**, and confirm.
2. Confirm the friendship ends, A appears under **Blocked** for B, and B's DM shows the **Unblock** bar.
3. As A, try sending a message in the DM and confirm it fails with "your message could not be delivered".
4. As B, click **Unblock** and confirm A can message B again.

Automated API smoke check:

```sh
cargo build --locked -p api
VERIFY_RATE_LIMITS=off .agents/skills/verify-adept/auth-smoke.sh pnpm --filter mock smoke:safety
```
