import { Bot } from "@riftnet/bot";

const sound = process.argv[2];
if (!sound) throw new Error("Pass an Ogg Opus file: node examples/call.mjs hello.ogg");

const bot = new Bot({
  token: process.env.RIFTNET_BOT_KEY,
  apiUrl: process.env.RIFTNET_API_URL,
});

bot.on("call", async (call) => {
  call.on("end", () => process.stdout.write("The call is over\n"));
  await call.join();
  await call.play(sound);
});
bot.on("ready", (me) => process.stdout.write(`${me.name} is online. Add it to a call\n`));
bot.on("disconnect", (reason) => console.warn(`Reconnecting: ${reason.message}`));
bot.on("error", (error) => console.error(error));

await bot.start();
