import { Bot } from "@riftnet/bot";

const bot = new Bot({
  token: process.env.RIFTNET_BOT_KEY,
  apiUrl: process.env.RIFTNET_API_URL,
});

bot.command("ping", ({ reply }) => reply("pong"));
bot.command("echo", ({ args, reply }) => reply(args.join(" ") || "Say something to echo"));

bot.on("ready", (me) => process.stdout.write(`${me.name} is online\n`));
bot.on("disconnect", (reason) => console.warn(`Reconnecting: ${reason.message}`));
bot.on("error", (error) => console.error(error));

await bot.start();
