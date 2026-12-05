# Blocking and reporting

Open someone's profile card or the profile panel in a DM, then choose **More** (the `…` button). The menu has **Block** and **Report**. To report a single message, open its menu and choose **Report message**.

![The More menu on a profile, with Block and Report](images/safety/1-profile-more-menu.png)

## What a block does

- Ends any friendship or pending friend request between the two of you.
- Neither person can send the other a friend request.
- Neither person can open a new DM, or send, edit, react, upload, or start or join a call in an existing DM.
- A DM call that is ringing or running ends right away.
- You can't add each other to a group. Groups you already share keep working.
- In shared groups and server channels, their messages collapse to **Blocked message · Show**. Reply quotes of their messages show "Blocked message".
- Presence, activity, typing, and profile updates stop flowing both ways. Each person sees the other go offline, as if they went invisible.
- The blocked person is never told. Their DM sends fail with "your message could not be delivered", and a friend request fails with a generic error.

Blocked people are listed under **Blocked** at the bottom of the **Friends** tab, each with **Unblock**. The DM with a blocked person shows an **Unblock** bar where the composer used to be, and the Call buttons are hidden.

| Confirm before blocking | DM with a blocked person |
| --- | --- |
| ![Block confirmation dialog](images/safety/2-block-confirm.png) | ![Blocked DM with collapsed messages and the Unblock bar](images/safety/3-blocked-dm.png) |
| **Blocked message in a group** | **Blocked list in the Friends tab** |
| ![A blocked user's message collapsed in a group](images/safety/4-blocked-message-in-group.png) | ![Blocked section in the Friends tab](images/safety/5-blocked-list.png) |

## What a report does

A report stores a reason (spam, harassment, or other), an optional note of up to 1,000 characters, and the reported message, if there is one. The reported person never sees it. The dialog can also block them in the same step.

The API refuses a message report unless the reporter can see the message and the reported user wrote it.

| Report a message | Report dialog | After sending |
| --- | --- | --- |
| ![Message menu with Report message](images/safety/6-report-message-menu.png) | ![Report dialog with reason, note and Also block](images/safety/7-report-dialog.png) | ![Thank-you screen after a report](images/safety/8-report-sent.png) |

There is no review screen yet. Read open reports with SQL:

```sql
SELECT r.created_at, r.reason, r.note, reporter.username AS reporter, target.username AS target,
       r.conversation_id, r.message_id
FROM user_reports r
JOIN users reporter ON reporter.id = r.reporter_id
JOIN users target ON target.id = r.target_id
WHERE r.status = 'open'
ORDER BY r.created_at DESC;

-- After handling one:
UPDATE user_reports SET status = 'reviewed' WHERE id = <id>;  -- or 'dismissed'
```

## API

| Method and path | What it does |
| --- | --- |
| `GET /blocks` | People you blocked, newest first |
| `PUT /blocks/{user_id}` | Block. Safe to repeat; a repeat also finishes a block that failed halfway. 30 per minute. |
| `DELETE /blocks/{user_id}` | Unblock. Safe to repeat. |
| `POST /reports` | `{ user_id, reason, note?, conversation_id?, message_id?, block? }`. 10 per hour. |

A `BlockUpdated` push goes only to the blocker's own devices, so their other sessions update right away.

## Check a block

Use two accounts, A and B, that are friends and share a DM.

1. As B, open A's profile and choose **More → Block**, then confirm.
2. Confirm both accounts lose the friendship. B sees A under **Blocked**, and B's DM shows the **Unblock** bar.
3. As A, send a message in the DM. It fails with "your message could not be delivered".
4. As B, choose **Unblock**. A can message B again.

Run the API smoke on a fresh local stack:

```sh
cargo build --locked -p api
VERIFY_RATE_LIMITS=off .agents/skills/verify-adept/auth-smoke.sh pnpm --filter mock smoke:safety
```
