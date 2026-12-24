# Bots and API keys

## How it works

A bot is a program that chats in your servers. You make the bot in Riftnet and give it an API key. Your code signs in with that key. Then the bot can read and send messages in the servers you added it to.

Everything is in **Settings → Developers → Bots**.

![Bot settings with one working key, one revoked key, and one server](images/bots/3-bot-card.png)

## Set up a bot

1. Click **New bot** and give it a name (up to 32 characters).
2. Open the bot and click **New key**. Name the key after the place that will use it, like "Home server".
3. Copy the key now. Riftnet shows it once and only stores a hash (a one-way fingerprint), so nobody can look it up later.
4. Under **Servers**, pick a server from **Add to a server…**. You must own the server.
5. Run your code with the key. The [bot SDK](bot-sdk.md) does the hard parts, and the [bot guides](bot-guides.md) have examples to copy.

| New bot | Copy the key |
| --- | --- |
| ![New bot dialog with a name field](images/bots/1-new-bot.png) | ![Dialog that shows a new API key once](images/bots/2-copy-key.png) |
| **Revoke a key** | **The bot in a channel** |
| ![Dialog that confirms revoking a key](images/bots/4-revoke-key.png) | ![A bot answering !ping and !roll in a channel](images/bots/5-bot-in-channel.png) |

## API keys

- Anyone with a key can act as your bot. Keep it out of your code and out of Git.
- A bot can have several keys. Use one for each place it runs, so you can revoke one without stopping the rest.
- Revoking works right away and can't be undone. A bot that is online with that key gets disconnected, at the latest 30 seconds later.
- If you lose a key, make a new one and revoke the old one.

## What a bot can do

| Can | Can't yet |
| --- | --- |
| Read new messages in its servers | Use DMs or group DMs |
| Send messages (60 a minute) | Edit, delete, or react to messages |
| Read old messages in a channel | Share its screen or see a shared one |
| List its servers and their channels | Use slash commands |
| Join a call you add it to (early test) | Join a call on its own |

The full list of what is coming is under [Planned](bot-guides.md#planned).

## Add a bot to a call

This is an early test. It works in calls in group DMs and direct messages. Later, bots join server voice channels instead.

1. Start your bot and join a call.
2. Choose **Bots in this call** (the robot button).
3. Click **Add** next to your bot. You can only add your own bots, and a call can have 3.

![A call with three people and a bot, which has a Bot badge](images/bots/6-bot-in-call.png)

- The bot can hear everyone and play sound. It can't read the chat, and it doesn't become a member of the group.
- Everyone sees the bot with a **Bot** badge. Anyone in the call can remove it from the same menu.
- If the person who added it leaves the group, the bot leaves too.
- A call still ends when one person is left, even if a bot is there.
- In a direct call, adding a bot ends the peer-to-peer link.
- If the menu says **Waiting for the bot**, your code isn't running or doesn't join calls.

## Current limits

- You can't rename or delete a bot, or give it an avatar yet.
- You can have up to 25 bots. Each bot can have up to 10 working keys. Revoked keys don't count.
- A bot can have 10 connections open at once, across all its keys.
- A bot can make 120 HTTP calls a minute, like listing its servers.
- If two copies of a bot run at once, both answer every command. Run one copy at a time.
- In a channel, a bot's avatar is a "?" until you open its profile, and the member list shows it as offline, even while it runs. The app only loads profiles and online status for friends and people you share a DM or group DM with. Other server members look the same.

## Technical details (API)

These need a normal signed-in user, who must own the bot:

| Method and path | Behavior |
| --- | --- |
| `GET /bots` | Lists your bots |
| `POST /bots` | `{ name }` makes a bot. Answers `409 too_many_bots` past 25 |
| `GET /bots/{bot_id}/keys` | Lists key names and dates, never the keys |
| `POST /bots/{bot_id}/keys` | `{ name }` makes a key and returns it once. Answers `409 too_many_keys` past 10 working keys |
| `DELETE /bots/{bot_id}/keys/{key_id}` | Revokes a key |
| `GET /bots/{bot_id}/servers` | Lists the servers the bot is in |
| `PUT /bots/{bot_id}/servers/{server_id}` | Adds the bot. You must own the server. Answers `409` if the bot is banned there |
| `DELETE /bots/{bot_id}/servers/{server_id}` | Removes the bot |

The bot itself uses its key. See [Developers](../product/developers.md) for the HTTP and WebSocket calls it can make.

## Verify bots

1. Make a bot, add it to a server you own, and create two keys.
2. Run the [ping example](bot-sdk.md#start) with the first key. Send `!ping` in a channel and confirm the bot answers `pong` with a **Bot** badge.
3. Revoke the second key. Confirm the bot still answers.
4. Start a group call and add the bot while running [the call example](bot-guides.md#play-sound-in-a-call). Confirm everyone hears it, then remove it as someone else.
5. Revoke the first key. Confirm the bot stops and prints "This API key is wrong or was revoked".
