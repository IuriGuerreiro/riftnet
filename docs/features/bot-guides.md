# Bot guides

Short examples for common jobs. Each one is a full program. If you don't have a bot yet, [set one up first](bots.md#set-up-a-bot). The [Bot SDK](bot-sdk.md) page lists every method and event.

## Before you start

The SDK is not on npm yet, so the examples run from the Riftnet repo.

1. In the repo folder, run `pnpm install`, then `pnpm --filter @riftnet/bot build`.
2. Save the example as `libs/bot-sdk/examples/bot.mjs`, so Node can find `@riftnet/bot`.
3. From `libs/bot-sdk`, run it with your key:

```sh
RIFTNET_BOT_KEY=rift_bot_... node examples/bot.mjs
```

On Windows, put `RIFTNET_BOT_KEY=rift_bot_...` in `libs/bot-sdk/.env` and run `node --env-file=.env examples/bot.mjs`. Git ignores `.env`.

## Read messages

`message` fires for every new message in the bot's servers, except the bot's own.

```js
import { Bot } from "@riftnet/bot";

const bot = new Bot({ token: process.env.RIFTNET_BOT_KEY });

bot.on("message", (message) => {
  console.log(`#${message.channelId} ${message.author.name}: ${message.text}`);
});
bot.on("disconnect", (reason) => console.warn("Disconnected:", reason.message));
bot.on("error", console.error);

await bot.start();
```

To follow one channel only, compare `message.channelId` with that channel's ID.

The bot reconnects on its own. The `disconnect` listener only tells you it happened. The other examples leave it out to stay short.

## Answer certain words

This bot replies when someone asks for the rules. It skips other bots, so two bots can't answer each other forever.

```js
import { Bot } from "@riftnet/bot";

const bot = new Bot({ token: process.env.RIFTNET_BOT_KEY });

bot.on("message", async (message) => {
  if (message.author.isBot) return;
  if (/\brules\b/i.test(message.text)) {
    await message.reply("**Rules:** be kind, no spam, have fun.");
  }
});
bot.on("error", console.error);

await bot.start();
```

Replies are normal messages in the same channel. [Markdown](messaging.md#how-it-works) works, so you can use bold, lists, links and code.

## Make a command

A command runs when a message starts with `!` and its name. The words after it arrive in `args`.

```js
import { Bot } from "@riftnet/bot";

const bot = new Bot({ token: process.env.RIFTNET_BOT_KEY });

bot.command("roll", async ({ message, args, reply }) => {
  const sides = Number(args[0] ?? 6);
  if (!Number.isInteger(sides) || sides < 2) {
    await reply("Try `!roll 20`");
    return;
  }
  const result = 1 + Math.floor(Math.random() * sides);
  await reply(`${message.author.name} rolled ${result}`);
});
bot.on("error", console.error);

await bot.start();
```

## Send automatic messages

`send` needs a channel ID. Look it up by name, then send on a timer. This bot posts every day at 18:00, in the time zone of the computer it runs on.

Server and channel names don't have to be unique. If two match, this takes the first one. To be sure, copy the IDs once and use them directly.

```js
import { Bot } from "@riftnet/bot";

const bot = new Bot({ token: process.env.RIFTNET_BOT_KEY });
bot.on("error", console.error);

async function findChannel(serverName, channelName) {
  const server = (await bot.servers()).find(({ name }) => name === serverName);
  if (!server) throw new Error(`The bot is not in ${serverName}`);
  const channel = (await bot.channels(server.id)).find(({ name }) => name === channelName);
  if (!channel) throw new Error(`No channel called ${channelName}`);
  return channel.id;
}

function everyDayAt(hour, job, after = new Date()) {
  const next = new Date(after);
  next.setHours(hour, 0, 0, 0);
  if (next <= after) next.setDate(next.getDate() + 1);
  setTimeout(() => {
    everyDayAt(hour, job, next);
    job().catch(console.error);
  }, next - new Date());
}

await bot.start();
const channelId = await findChannel("Game Night", "general");
everyDayAt(18, () => bot.send(channelId, "Game night starts in an hour!"));
```

- The program must keep running. If it is off at 18:00, that day's message is skipped.
- Each run is planned from the one before, not from the clock, so a timer that fires a little early can't post twice.
- A bot can send 60 messages a minute. Past that, `send` waits and tries again.

## Read older messages

`history` returns up to 50 messages, newest first. To go further back, pass the ID of the oldest one you have. This prints the last 200 messages in a channel, oldest first.

```js
import { Bot } from "@riftnet/bot";

const bot = new Bot({ token: process.env.RIFTNET_BOT_KEY });
bot.on("error", console.error);

await bot.start();

const [server] = await bot.servers();
const [channel] = await bot.channels(server.id);

const messages = [];
while (messages.length < 200) {
  const page = await bot.history(channel.id, messages.at(-1)?.id);
  if (page.length === 0) break;
  messages.push(...page);
}
for (const { author, text } of messages.reverse()) console.log(`${author.name}: ${text}`);

bot.stop();
```

Messages sent while the bot was offline don't fire `message` later. Use `history` to catch up.

## Planned

**None of this works yet.** It is what we want to add, and it may change. Server channels are text only for people too, so most of it has to reach the app first.

| Feature | What a bot could do |
| --- | --- |
| Calls | Join a call, play sound and listen. This is next. |
| Screen sharing | Show a video or a live picture in a call |
| Embeds | Send cards with a title, colour, image and fields |
| Files | Send and read images and other files |
| Reactions | React to messages, and see who reacted |
| Edit, delete and real replies | Change or remove its messages, and quote the one it answers |
| Direct messages | Talk to one person outside a server |
| Slash commands and buttons | Let people pick `/roll` from a list, or click a button |
| Join and leave events | Welcome new members |
| Moderation | Delete messages and ban people, if the server allows it |
