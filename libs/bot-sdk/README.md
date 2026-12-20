# Riftnet bot SDK

Write Riftnet bots in TypeScript or JavaScript. Needs Node 22 or newer. Not on npm yet, so use it from this repo.

## Start

1. In Riftnet, open **Settings → Developers → Bots**. Make a bot, create a key, and add the bot to a server you own.
2. Run the example from this folder:

```sh
pnpm --filter @riftnet/bot build
RIFTNET_BOT_KEY=rift_bot_... node examples/ping.mjs
```

3. Send `!ping` in a channel.

```js
import { Bot } from "@riftnet/bot";

const bot = new Bot({ token: process.env.RIFTNET_BOT_KEY });

bot.command("ping", ({ reply }) => reply("pong"));
bot.on("message", (message) => console.log(message.author.name, message.text));

await bot.start();
```

Keep the key secret. Anyone who has it can act as your bot.

## Options

| Option   | What it does                                | Default                   |
| -------- | ------------------------------------------- | ------------------------- |
| `token`  | The bot's API key                           | required                  |
| `prefix` | What a message starts with to be a command  | `!`                       |
| `apiUrl` | The Riftnet API to use                      | `https://api.riftnet.app` |

## Methods

| Method                          | What it does                                                          |
| ------------------------------- | --------------------------------------------------------------------- |
| `start()`                       | Signs in and stays online. Rejects if the key is wrong.               |
| `stop()`                        | Disconnects for good.                                                 |
| `command(name, handler)`        | Runs on `!name`. The handler gets `{ message, args, reply }`.         |
| `send(channelId, text)`         | Sends a message. Never sends twice, even if the connection drops.     |
| `history(channelId, beforeId?)` | Up to 50 messages, newest first.                                      |
| `servers()`                     | The servers the bot is in.                                            |
| `channels(serverId)`            | The channels in one server.                                           |

## Events

| Event           | When                                                                             |
| --------------- | -------------------------------------------------------------------------------- |
| `ready`         | Signed in. Fires again after every reconnect.                                    |
| `message`       | A message in any channel the bot sees, except its own.                           |
| `serverRemoved` | The bot was removed from a server.                                               |
| `disconnect`    | The connection dropped. The bot reconnects on its own.                           |
| `error`         | A handler failed, or the key was revoked. Without a listener, Node exits.        |

## Good to know

- Other bots can't trigger commands, so two bots can't loop. They do fire `message`, so check `message.author.isBot` before you answer there.
- A bot can send 60 messages a minute. Past that, `send` waits and tries again.
- Messages sent while the bot is offline don't fire events later. Use `history` to catch up.
- IDs are strings, because they are too big for JavaScript numbers.
