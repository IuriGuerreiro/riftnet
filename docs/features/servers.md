# Community servers and text channels

## How it works

Community servers let a group of people organize text channels under one roof with invite links and a member list. Today, community servers run on the main Riftnet hub rather than as independently self-hosted nodes.

What is supported today:

- **Server creation and channels:** Creating a server automatically creates `#general`. Channels can be created, edited and deleted (up to 100 per server).
- **Invites and membership:** One invite link per server. Members can be kicked, banned and unbanned. Anyone except the owner can leave from the server menu.
- **Roles:** Each server has an owner, a built-in Admin role, an Everyone role and up to 50 custom roles. See [roles](#roles).
- **Private and read-only channels:** Each channel picks which roles can see it and which can post. See [channel access](#channel-access).
- **Bots:** The owner can add their own [bots](bots.md). Roles and channel access apply to bots like any member.
- **Channel chat:** Reply, react, attach files, and edit or delete your own messages. Read-only members can still remove their own reactions and messages.
- **Sidebar:** Managers can create categories, drag channels and categories into order, or right-click for move and edit actions. Deleting a category keeps its channels. Categories are organizational and do not grant access. The last channel and collapsed sections are remembered per account on this device.
- **Unread activity:** Dots indicate new messages and numbers count messages mentioning your `@username`. Open a channel at the latest message to mark it read. Tracking begins with the channel activity migration.
- **Appearance:** Under Server settings → Overview, members with Manage server can change the icon or optional banner. Choose a PNG, JPEG, GIF or WebP up to 8 MB. Icons are square and banners are cropped to 5:2.
- **Members:** Switch between highest role and online status. Existing activity privacy settings still apply.

Current limits:

- Channel chat has no typing indicators, mention suggestions or moderator deletion.
- There are no server voice channels yet. Calls live in DMs and group DMs.
- There is no ownership transfer, and no way to delete a server.
- Deleting a channel makes its messages unreachable, but the message rows stay in ScyllaDB.
- Channel messages do not trigger desktop or in-app [notifications](notifications.md#platform-limits) yet.

## Roles

A member can hold several roles, and their permissions add up.

| Role | What it can do |
| --- | --- |
| Owner | Everything. One per server, and nobody can kick or ban them. |
| Admin | Everything except managing the owner or other admins. Only the owner can give it out. |
| Custom | The permissions you pick: manage server, manage roles, manage channels, invite, kick, ban. |
| Everyone | The default for all members. It starts with no permissions. |

Roles have an order. These rules stop people from gaining power they were not given:

- You can only manage roles and members ranked below your highest role.
- You can only grant or remove permissions you have yourself. Taking a role from someone or deleting it counts too.
- Only the owner can change their own roles.

Open **Server settings** from the server name menu to manage roles, members, bans and the server name. You only see the tabs you have permission to use.

## Channel access

Each channel lists the roles that can see it and the roles that can post. Set them when you create or edit a channel. Channels hidden from Everyone show a lock. A role that can post can also see. The owner and admins always have full access.

- New channels are open to Everyone, and so are channels that existed before roles.
- Hidden channels are left out of the channel list, history and live messages. Asking for one returns `channel_not_found`, the same as a channel that does not exist.
- If you delete the only role that could see a channel, the channel becomes visible to the owner and admins only.
- You cannot save a change that would hide the channel from yourself.
- Channel names are unique per server. Someone who can manage channels gets `channel_name_taken` when they reuse a hidden channel's name, so they can tell that name exists.

Changes reach connected members live through the `ServerUpdated` event.

## Technical references

Permission rules live in [permissions.rs](../../services/api/src/features/servers/permissions.rs) and [role_service.rs](../../services/api/src/features/servers/role_service.rs). The `server_channel_grants` view in [0019_server_roles.sql](../../services/api/migrations/0019_server_roles.sql) is the single place that decides who can open a channel.

Server HTTP routes live in [services/api/src/features/servers/mod.rs](../../services/api/src/features/servers/mod.rs), and channel messaging logic lives in [services/api/src/features/servers/channel_service.rs](../../services/api/src/features/servers/channel_service.rs).

## Verify with two accounts

1. Create a test server as account A (the owner). Create a new text channel and rename it.
2. Generate an invite link and open it in account B's signed-in session. Accept it and confirm the server appears in B's server rail.
3. Open the same channel in both sessions, send a message, and confirm the other session receives it live. Reload and confirm it persists in history.
4. As A, ban B from the member list. Confirm B loses access to the server, cannot reopen the channel, and cannot rejoin while banned.
5. Unban B and confirm B can rejoin with a valid invite. Revoke the invite and confirm it no longer admits another account.
6. Give B a custom role, then make a channel only that role can see. Confirm B sees it and a third account does not. Take the role away and confirm the channel disappears for B without a reload.
7. Make a channel that Everyone can see but only one role can post in. Confirm other members can read it but not post.
