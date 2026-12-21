# Community servers and text channels

## How it works

Community servers let a group of people organize text channels under one roof with invite links and a member list. Today, community servers run on the main Riftnet hub rather than as independently self-hosted nodes.

What is supported today:

- **Server creation and channels:** Creating a server automatically creates `#general`. The owner can create and rename text channels (up to 100 per server).
- **Invites and membership:** Every member can see the member list. The owner can create or revoke the server's invite link, and ban or unban members. Non-owner members can leave from the server menu.
- **Bots:** The owner can add their own [bots](bots.md).
- **Channel chat:** Send and receive live text messages and scroll through channel history.

Current limits:

- Channel chat is text only. Attachments, replies, edits, deletes, and emoji reactions are not wired up for server channels yet.
- There are no server voice channels yet. Calls live in DMs and group DMs.
- You can't rename or delete a server, delete a channel, or kick someone without banning them.
- Permissions are owner vs member only (no custom roles yet).
- Channel messages do not trigger desktop or in-app [notifications](notifications.md#platform-limits) yet.

## Technical references

Server HTTP routes live in [services/api/src/features/servers/mod.rs](../../services/api/src/features/servers/mod.rs), and channel messaging logic lives in [services/api/src/features/servers/channel_service.rs](../../services/api/src/features/servers/channel_service.rs).

## Verify with two accounts

1. Create a test server as account A (the owner). Create a new text channel and rename it.
2. Generate an invite link and open it in account B's signed-in session. Accept it and confirm the server appears in B's server rail.
3. Open the same channel in both sessions, send a message, and confirm the other session receives it live. Reload and confirm it persists in history.
4. As A, ban B from the member list. Confirm B loses access to the server, cannot reopen the channel, and cannot rejoin while banned.
5. Unban B and confirm B can rejoin with a valid invite. Revoke the invite and confirm it no longer admits another account.
