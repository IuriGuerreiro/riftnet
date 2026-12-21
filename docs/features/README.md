# Feature map

This map lists what ships today in the Riftnet web app, Electron desktop app, and backend API. Each page starts with a plain-English summary of what the feature does and its current limits, followed by verification steps and technical references.

| Feature | What it covers |
| --- | --- |
| [Accounts and sessions](auth.md) | Email registration, username setup, sign-in, password reset, email verification codes, and device sessions. |
| [Messaging and group DMs](messaging.md) | 1-on-1 DMs, group DMs (3 to 5 people), Markdown, replies, edits, deletes, emoji reactions, and media embeds. |
| [Community servers and text channels](servers.md) | Hub-hosted servers, text channels, roles and permissions, private channels, invite links, kicks and bans. |
| [Bots and API keys](bots.md) | Making bots, API keys, adding bots to servers, and what bots can do. |
| [Bot guides](bot-guides.md) | Examples for reading messages, automatic messages and commands, plus what is planned for bots. |
| [Bot SDK](bot-sdk.md) | Writing bots in TypeScript or JavaScript, with commands and automatic reconnects. |
| [Calls and screen sharing](calls.md) | Voice calls, 1440p screen sharing with experimental 120 FPS, noise suppression, per-friend EQ, voice leveling, clips, zoom, and laser pointer. |
| [Electron desktop](desktop.md) | App-owned screen/window picker, global push-to-talk, Share Play remote control, native notifications, and auto-updates. |
| [Attachments](attachments.md) | Chunked file uploads up to 100 MiB, inline image/video previews, and 7-day retention. |
| [Friends and presence](friends.md) | Friend requests, online/idle/DND/invisible status, manual game activity, and joining friend calls. |
| [Profiles](profiles.md) | Display name, bio, pronouns, custom status, avatar, banner, and card accent color. |
| [Notifications](notifications.md) | Desktop popups, in-app toasts, per-chat mutes, category toggles, and privacy modes. |
| [Blocking and reporting](safety.md) | Blocking users across DMs/calls/groups and submitting account or message reports. |

These guides describe expected behavior of the shipped app, not a live test report. For planned features (such as camera video or federated nodes), see [Project idea](../product/README.md).

For local stack setup and verification evidence rules, see the [verification skill](../../.agents/skills/verify-adept/SKILL.md).
