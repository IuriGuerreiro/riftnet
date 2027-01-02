# Riftnet bot SDK

Write Riftnet bots in TypeScript or JavaScript.

```js
import { Bot } from "@riftnet/bot";

const bot = new Bot({ token: process.env.RIFTNET_BOT_KEY });
bot.command("ping", ({ reply }) => reply("pong"));
bot.on("error", console.error);
await bot.start();
```

The [bot SDK guide](../../docs/features/bot-sdk.md) covers setup, every option, and how it works. To get an API key, see [Bots and API keys](../../docs/features/bots.md).
