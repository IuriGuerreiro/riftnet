# Community servers and text channels

Use the server rail to create a server or accept an invite link. A server has text channels, a member list, and an owner. The owner can create and rename channels, rotate access by revoking and creating invite links, and ban or unban members. Members can leave from the server menu.

Channel chat supports sending and receiving text and paginating history. There are no channel attachments, reactions, or calls in this client flow. Channel messages do not currently trigger [notifications](notifications.md#platform-limits). The [server routes](../../services/api/src/features/servers/mod.rs) and [channel service](../../services/api/src/features/servers/channel_service.rs) describe the current surface.

## Check with two accounts

1. Create a test server as the owner. Create a text channel and rename it.
2. Generate an invite and open it in a second signed-in session. Accept it and check the new server appears in its rail.
3. Open the same channel in both sessions; send a message and confirm the other session receives it. Reload and verify it is in history.
4. Ban the member from the member list. Verify the other account loses the server, cannot reopen the channel, and cannot rejoin while banned.
5. Unban the member and rejoin with a valid invite. Revoke the invite and verify it no longer admits another eligible account.
