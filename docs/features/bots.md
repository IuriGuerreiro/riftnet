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
| Read old messages in a channel | Join calls |
| List its servers and their channels | Use slash commands |

The full list of what is coming is under [Planned](bot-guides.md#planned).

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
4. Revoke the first key. Confirm the bot stops and prints "This API key is wrong or was revoked".
