# Messaging and group DMs

## How it works

Riftnet supports 1-on-1 direct messages and small group DMs (3 to 5 people). Messages are delivered live over WebSocket and stored on our servers so people still receive them while offline.

What is supported in DMs and group DMs today:

- **Real-time text with Markdown:** Bold, italic, strikethrough, inline code, fenced code blocks with copy buttons and on-demand syntax highlighting, headings, quotes, ordered/unordered lists, spoilers, and clickable HTTP(S) links. Raw HTML and Markdown images stay as plain text.
- **External links** show the destination host and full address before opening. Choose **Open link** to continue or **Cancel** to stay in chat. Links to the configured Riftnet web origin open directly.
- **Replies, edits, and deletes:** Reply to any earlier message in the same conversation, edit your own messages, or permanently delete them.
- **Emoji reactions:** React with Unicode emoji (up to 20 unique emojis per message) and see who reacted.
- **Media embeds:** Links to YouTube, TikTok, Instagram, Bilibili, X, and Streamable expand into inline previews (up to 3 per message, fetched through the API's cached `/embeds/preview` endpoint).
- **Typing indicators and private unread counts:** See when someone is typing, and track your own unread count (it stops counting at 10) without sending read receipts to other people.
- **Faster typing:** Type `:` for emoji suggestions. Messages can be up to 4,000 characters.
- **Attachments:** Attach up to 10 files per message; see [Attachments](attachments.md).

![Riftnet shows the website and full address before opening an external link](images/safety/external-link.png)

Current limits:

- Group DMs are capped at 5 members.
- Full-text message search is not implemented yet.
- Direct messages are currently stored as plain text (protected by TLS in transit), not end-to-end encrypted yet.
- Server text channels support replies, edits, deletes, reactions, and attachments, but not typing indicators or reporting a single message. See [Community servers](servers.md).

## Using DMs and groups

- Open a 1-on-1 DM by clicking a friend in **Friends**. You can also choose **+** next to **Messages**, then **New message**.
- Create a group DM with **+** → **Create group**. Enter a group name and your friends' usernames, separated by commas.
- Open **Group options** in the conversation header to add people, rename the group, or leave it.

## Verify messages and group membership

Prepare three accounts where the group creator is already friends with the other two.

1. Open a DM between two accounts, send a message with Markdown and a supported video link, and confirm the other account receives it live without reloading.
2. Reply to the message, add a Unicode emoji reaction, edit the original message, and then delete it. Confirm the other session reflects each change.
3. With three accounts, create a group DM and confirm all three members see the group and receive new messages.
4. Rename the group from its header and confirm another member sees the new name. Have that member choose **Group options** → **Leave group** and confirm the group disappears from their sidebar.

For protocol-level checks, run [tools/mock/src/smoke-ws.ts](../../tools/mock/src/smoke-ws.ts). For technical details, see [docs/architecture/messaging.md](../architecture/messaging.md) and [docs/architecture/dms.md](../architecture/dms.md).
