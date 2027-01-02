# Bot SDK

Write Riftnet bots in TypeScript or JavaScript. Needs Node 22 or newer. Not on npm yet, so use it from the [Riftnet repo](../../README.md).

## Start

1. In Riftnet, open **Settings → Developers → Bots**. Make a bot, create a key, and add the bot to a server you own. The [bots guide](bots.md) has screenshots.
2. In the repo folder, install and build the SDK once:

```sh
pnpm install
pnpm --filter @riftnet/bot build
```

3. Go to `libs/bot-sdk` and run the example with your key:

```sh
cd libs/bot-sdk
RIFTNET_BOT_KEY=rift_bot_... node examples/ping.mjs
```

On Windows, put `RIFTNET_BOT_KEY=rift_bot_...` in a file called `.env` in `libs/bot-sdk`, then run `node --env-file=.env examples/ping.mjs`. Git ignores `.env`, so the key stays out of commits.

4. Send `!ping` in a channel.

```js
import { Bot } from "@riftnet/bot";

const bot = new Bot({ token: process.env.RIFTNET_BOT_KEY });

bot.command("ping", ({ reply }) => reply("pong"));
bot.on("message", (message) => console.log(message.author.name, message.text));
bot.on("disconnect", (reason) => console.warn("Disconnected:", reason.message));
bot.on("error", (error) => console.error(error));

await bot.start();
```

Keep the key secret. Anyone who has it can act as your bot.

For more examples, like automatic messages, see the [bot guides](bot-guides.md).

To test against your own Riftnet server, also set `RIFTNET_API_URL`, like `http://127.0.0.1:7100`.

## Options

| Option   | What it does                                | Default                   |
| -------- | ------------------------------------------- | ------------------------- |
| `token`  | The bot's API key                           | required                  |
| `prefix` | What a message starts with to be a command  | `!`                       |
| `apiUrl` | The Riftnet API to use                      | `https://api.riftnet.app` |

## Methods

| Method                          | What it does                                                          |
| ------------------------------- | --------------------------------------------------------------------- |
| `start()`                       | Signs in and stays online. Rejects if the key is wrong. If Riftnet can't be reached, it keeps trying. |
| `stop()`                        | Disconnects for good.                                                 |
| `command(name, handler)`        | Runs on `!name`. The handler gets `{ message, args, reply }`.         |
| `send(channelId, text)`         | Sends a message. If the connection drops, it tries again, and Riftnet still posts it only once. |
| `history(channelId, beforeId?)` | Up to 50 messages, newest first. For older ones, pass the last message's `id` as `beforeId`. |
| `servers()`                     | The servers the bot is in.                                            |
| `channels(serverId)`            | The channels the bot can see in one server.                           |

A server and a channel are both `{ id, name }`. A message has:

| Field           | What it is                                     |
| --------------- | ---------------------------------------------- |
| `id`            | The message ID                                 |
| `channelId`     | Where it was sent. Use it with `send`          |
| `author`        | `{ id, name, isBot }`                          |
| `text`          | What it says                                   |
| `reply(text)`   | Sends a message to the same channel            |

## Calls

A bot can join a voice call, play sound and listen. **This is an early test.** Today it works in calls in group DMs and direct messages. Later it moves to server voice channels.

Only someone in the call who owns the bot can [add it](bots.md#add-a-bot-to-a-call). Your code then gets a `call` event:

```js
bot.on("call", async (call) => {
  await call.join();
  await call.play("hello.ogg");
});
```

| On a call          | What it does                                                          |
| ------------------ | --------------------------------------------------------------------- |
| `id`               | The call's ID                                                         |
| `userIds`          | Who is in the call, without the bot                                   |
| `join()`           | Connects to the call's audio                                          |
| `play(source)`     | Plays a file path or a stream of Ogg Opus. Finishes when the sound does. A new `play` stops the old one |
| `stopPlaying()`    | Stops the sound                                                       |
| `leave()`          | Leaves. Someone has to add the bot again before it can come back      |

| Call event | Your function gets                      | When                                    |
| ---------- | --------------------------------------- | --------------------------------------- |
| `audio`    | `{ userId, kind, opus, timestamp }`     | About 50 times a second for each person who talks |
| `update`   | Nothing                                 | Something changed, like who is in the call |
| `end`      | Nothing                                 | The call is over, or the bot was removed |

`kind` is `voice`, or `screen` for the sound of a shared screen. `opus` is one packet of compressed sound. `timestamp` counts in 1/48000 of a second.

If the bot loses its connection, it joins the call again on its own.

## Events

| Event           | Your function gets | When                                                                      |
| --------------- | ------------------ | ------------------------------------------------------------------------- |
| `ready`         | `{ id, name }` of the bot | Signed in. Fires again after every reconnect.                      |
| `message`       | The message        | A new message in any of the bot's servers, except its own.                |
| `call`          | The [call](#calls) | Someone added the bot to a call. Fires again after a restart if the call is still on. |
| `serverRemoved` | The server's ID    | The bot was removed from a server.                                        |
| `disconnect`    | A `RiftnetError`   | The connection dropped. The bot reconnects on its own.                    |
| `error`         | The error          | A handler failed, or the key was revoked. Without a listener, Node exits. |

## How it works

The bot keeps one WebSocket open to Riftnet. That is a connection where both sides can send at any time, so new messages arrive without asking for them.

```mermaid
sequenceDiagram
    participant Code as Your code
    participant SDK
    participant API as Riftnet
    Code->>SDK: bot.start()
    SDK->>API: Connect and send the API key
    API-->>SDK: Key is good
    SDK-->>Code: ready
    API-->>SDK: New message "!ping"
    SDK-->>Code: message, then your ping command
    Code->>SDK: reply("pong")
    SDK->>API: Send "pong"
    API-->>SDK: Sent
```

**A message comes in.** The SDK drops the bot's own messages and fires `message` for the rest. If the text starts with the prefix, it splits it up: `!roll 20` runs the `roll` command with `args` set to `["20"]`.

**You send something.** Each request gets a number, and Riftnet puts the same number on its answer. That is how `send` knows which answer is its own. `servers` and `channels` use normal HTTP requests instead.

**The connection drops.** The SDK checks the connection every 30 seconds. If it is gone, the bot fires `disconnect` and tries again after about a second. Each failed try waits longer, up to 30 seconds. When it is back, `ready` fires again.

**A send gets cut off.** `send` waits for the bot to come back and tries again, up to 5 times in total. Every try carries the same one-time ID, so Riftnet posts the message once. Riftnet remembers that ID for 24 hours, so the SDK gives up after 23 hours and throws `timeout`.

**Sending too fast.** Riftnet answers `rate_limited` and says how long to wait. `send` waits that long and tries again. Waiting doesn't count as one of the 5 tries.

**The key is wrong or revoked.** Retrying can't help, so the bot stops. If it was still starting, `start()` rejects. If it was running, it fires `error`.

| File                | What is in it                                             |
| ------------------- | --------------------------------------------------------- |
| `src/bot.ts`        | The `Bot` class: commands, events, reconnects, retries    |
| `src/connection.ts` | One WebSocket: matches answers to requests, checks it is alive |
| `src/call.ts`       | One call: join, play in time, rejoin                      |
| `src/voice.ts`      | The audio connection to the media server, using [werift](https://github.com/shinyoshiaki/werift-webrtc) |
| `src/ogg.ts`        | Reads sound out of Ogg Opus files                         |
| `src/error.ts`      | `RiftnetError`                                            |
| `src/gen/`          | Message types made from `proto/` by the build. Don't edit |

## Errors

Failed calls throw a `RiftnetError` with a `code` and a `message`:

| Code              | What it means                                                  |
| ----------------- | -------------------------------------------------------------- |
| `invalid_token`   | The key is wrong or was revoked                                |
| `missing_token`   | `new Bot()` got no `token`                                     |
| `already_started` | `start()` was called twice                                     |
| `stopped`         | The bot isn't running. Call `start()` before `send` or `history` |
| `invalid_id`      | An ID isn't a number in a string, like `"123"`. Names don't work, use the ID |
| `invalid_message` | The text is empty or over 8192 bytes. The SDK checks this before sending |
| `not_found`       | No such server, or the bot isn't in it                         |
| `channel_not_found` | No such channel, or the bot can't see it                     |
| `channel_read_only` | The bot can read this channel but not post in it             |
| `bad_cursor`      | `history` got a `beforeId` Riftnet can't use                   |
| `rate_limited`    | Sending too fast. `send` and `history` wait and try again, so you only see this if the wait would run past 23 hours |
| `timeout`         | Riftnet took over 15 seconds to answer. `send` and `history` try 5 times first |
| `connect_failed`  | `servers` or `channels` couldn't reach Riftnet                 |
| `bad_reply`       | Riftnet sent something the SDK can't read                      |
| `bad_audio`       | The sound isn't Ogg Opus                                       |
| `not_joined`      | `play` was used before `join`                                  |
| `call_not_found`  | The call is over, or the bot was removed from it               |
| `call_ended`      | You used a call that is already over                           |
| `call_failed`     | Couldn't connect to the call's audio within 15 seconds         |
| `internal`        | Something broke inside Riftnet. Try again later                |

The `disconnect` event gets a `RiftnetError` too. Its code says why the connection closed:

| Code               | What it means                                                       |
| ------------------ | ------------------------------------------------------------------- |
| `closed`           | The connection dropped, often a network problem                     |
| `server_restarting`| Riftnet is restarting                                               |
| `too_many_sockets` | Your bot already has 10 connections open, across all its keys       |
| `bad_reply`        | Riftnet sent something the SDK can't read                           |
| `session_revoked`  | The key was revoked. The bot stops and fires `error` with `invalid_token` |

The bot reconnects after every one of these, except `session_revoked`.

## Good to know

- Other bots can't trigger commands, so two bots can't loop. They do fire `message`, so check `message.author.isBot` before you answer there.
- A bot can send 60 messages and read history 120 times a minute. Past that, `send` and `history` wait and try again.
- `servers` and `channels` share a limit of 120 calls a minute.
- If you run two copies of a bot, both get every message and both answer every command. Run one copy at a time.
- Messages sent while the bot is offline don't fire events later. Use `history` to catch up.
- IDs are strings, because they are too big for JavaScript numbers.

## Work on the SDK

```sh
pnpm --filter @riftnet/bot build
pnpm --filter @riftnet/bot test
```
