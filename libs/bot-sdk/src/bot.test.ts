import { once } from "node:events";
import { createServer, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { inspect } from "node:util";

import { create, fromBinary, type MessageInitShape, toBinary } from "@bufbuild/protobuf";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { type WebSocket as Socket, WebSocketServer } from "ws";

import { Bot } from "./bot.js";
import type { RiftnetError } from "./error.js";
import { type Envelope, EnvelopeSchema } from "./gen/v1/envelope_pb.js";

type Payload = NonNullable<MessageInitShape<typeof EnvelopeSchema>["payload"]>;
type Sent = Extract<Envelope["payload"], { case: "sendChannelMessage" }>["value"];

const TOKEN = "rift_bot_test";
let http: HttpServer;
let sockets: WebSocketServer;
let bot: Bot;
let live: Socket[];
let sent: Sent[];
let answerSend: (message: Sent, socket: Socket) => Payload | null;
let afterPong: ((socket: Socket) => void) | undefined;

function write(socket: Socket, id: bigint, payload: Payload) {
  socket.send(toBinary(EnvelopeSchema, create(EnvelopeSchema, { id, payload })));
}

function say(text: string, author: { id?: bigint; isBot?: boolean } = {}) {
  const value = {
    id: 1n,
    channelId: 5n,
    authorId: author.id ?? 2n,
    authorName: "Ana",
    authorIsBot: author.isBot ?? false,
    text,
  };
  for (const socket of live) write(socket, 0n, { case: "channelMessage", value });
}

function echo(message: Sent): Payload {
  const { channelId, text } = message;
  return {
    case: "channelMessage",
    value: { id: 9n, channelId, authorId: 7n, authorName: "Botty", authorIsBot: true, text },
  };
}

function refuse(code: string, retryAfterMs = 0n): Payload {
  return { case: "error", value: { code, message: code, retryAfterMs } };
}

function serve(socket: Socket) {
  socket.on("message", (bytes) => {
    const { id, payload } = fromBinary(EnvelopeSchema, new Uint8Array(bytes as Buffer));
    if (payload.case === "authenticate") {
      if (payload.value.accessToken !== TOKEN) {
        write(socket, 0n, refuse("invalid_token"));
        socket.close(4001);
        return;
      }
      write(socket, id, { case: "authOk", value: { user: { id: 7n, displayName: "Botty" } } });
    } else if (payload.case === "ping") {
      live.push(socket);
      write(socket, id, { case: "pong", value: {} });
      afterPong?.(socket);
    } else if (payload.case === "sendChannelMessage") {
      sent.push(payload.value);
      const answer = answerSend(payload.value, socket);
      if (answer) write(socket, id, answer);
    }
  });
  socket.on("close", () => (live = live.filter((other) => other !== socket)));
}

beforeEach(async () => {
  live = [];
  sent = [];
  answerSend = echo;
  afterPong = undefined;
  http = createServer((request, response) => {
    if (request.headers.authorization !== `Bearer ${TOKEN}`) {
      response.writeHead(401, { "content-type": "application/json" });
      response.end(JSON.stringify({ code: "invalid_bot_token", message: "no" }));
      return;
    }
    const known = request.url === "/bot/servers";
    response.writeHead(known ? 200 : 404, { "content-type": "application/json" });
    response.end(
      JSON.stringify(
        known ? [{ id: "3", name: "Home", is_owner: false }] : { code: "not_found", message: "no" },
      ),
    );
  });
  sockets = new WebSocketServer({ server: http, path: "/ws" });
  sockets.on("connection", serve);
  http.listen(0, "127.0.0.1");
  await once(http, "listening");
  bot = newBot(TOKEN);
});

afterEach(() => {
  bot.stop();
  for (const socket of sockets.clients) socket.terminate();
  sockets.close();
  http.close();
});

function newBot(token: string) {
  return new Bot({ token, apiUrl: `http://127.0.0.1:${(http.address() as AddressInfo).port}/` });
}

test("answers a command with its arguments", async () => {
  bot.command("Roll", ({ args, reply }) => reply(`rolled ${args.join("+")}`));
  await bot.start();
  say("!roll  2 6");
  await vi.waitFor(() => expect(sent[0]?.text).toBe("rolled 2+6"));
  expect(sent[0]?.channelId).toBe(5n);
});

test("ignores commands from bots and its own messages", async () => {
  const command = vi.fn();
  const message = vi.fn();
  bot.command("ping", command).on("message", message);
  await bot.start();
  say("!ping", { id: 7n, isBot: true });
  say("!ping", { id: 8n, isBot: true });
  say("last");
  await vi.waitFor(() => expect(message).toHaveBeenCalledTimes(2));
  expect(command).not.toHaveBeenCalled();
});

test("rejects start with a wrong key and does not retry", async () => {
  const wrong = newBot("rift_bot_wrong");
  const connections = vi.fn();
  sockets.on("connection", connections);
  await expect(wrong.start()).rejects.toMatchObject({
    code: "invalid_token",
    message: "This API key is wrong or was revoked",
  });
  expect(connections).toHaveBeenCalledTimes(1);
  await expect(wrong.send("5", "hi")).rejects.toMatchObject({ code: "stopped" });
});

test("reconnects and resends with the same nonce", async () => {
  const reasons: string[] = [];
  bot.on("disconnect", (reason: RiftnetError) => reasons.push(reason.code));
  await bot.start();
  answerSend = (_, socket) => {
    answerSend = echo;
    write(socket, 0n, refuse("server_restarting"));
    socket.close(1012);
    return null;
  };
  await expect(bot.send("5", "hello")).resolves.toMatchObject({ text: "hello" });
  expect(reasons).toEqual(["server_restarting"]);
  expect(sent).toHaveLength(2);
  expect(sent[0]?.nonce).toBe(sent[1]?.nonce);
});

test("waits when rate limited, and passes other errors on", async () => {
  await bot.start();
  answerSend = () => {
    answerSend = echo;
    return refuse("rate_limited", 20n);
  };
  await expect(bot.send("5", "hi")).resolves.toMatchObject({ text: "hi" });
  answerSend = () => refuse("not_found");
  await expect(bot.send("6", "hi")).rejects.toMatchObject({ code: "not_found" });
  expect(sent).toHaveLength(3);
});

test("reports a failing handler and keeps running", async () => {
  const errors = vi.fn();
  bot.on("error", errors);
  bot.command("boom", () => Promise.reject(new Error("boom")));
  bot.command("ok", ({ reply }) => reply("fine"));
  await bot.start();
  say("!boom");
  say("!ok");
  await vi.waitFor(() => expect(sent[0]?.text).toBe("fine"));
  expect(errors).toHaveBeenCalledWith(expect.objectContaining({ message: "boom" }));
});

test("reports an error when the key is revoked while running", async () => {
  const error = once(bot, "ready").then(() => new Promise((resolve) => bot.once("error", resolve)));
  await bot.start();
  sockets.removeAllListeners("connection");
  sockets.on("connection", (socket) => {
    socket.on("message", () => {
      write(socket, 0n, refuse("invalid_token"));
      socket.close(4001);
    });
  });
  for (const socket of live) socket.close(4003);
  await expect(error).resolves.toMatchObject({ code: "invalid_token" });
});

test("lists servers over HTTP and surfaces API errors", async () => {
  await expect(bot.servers()).resolves.toEqual([{ id: "3", name: "Home" }]);
  await expect(bot.channels("3")).rejects.toMatchObject({ code: "not_found" });
});

test("HTTP calls fail with the same error codes as the connection", async () => {
  await expect(newBot("wrong").servers()).rejects.toMatchObject({ code: "invalid_token" });
  const offline = new Bot({ token: TOKEN, apiUrl: "http://127.0.0.1:1" });
  await expect(offline.servers()).rejects.toMatchObject({ code: "connect_failed" });
});

test("stop rejects a pending start", async () => {
  const offline = new Bot({ token: TOKEN, apiUrl: "http://127.0.0.1:1" });
  const starting = expect(offline.start()).rejects.toMatchObject({ code: "stopped" });
  offline.stop();
  await starting;
});

test("recovers when the socket closes right after signing in", async () => {
  afterPong = (socket) => {
    afterPong = undefined;
    socket.close(1012);
  };
  await bot.start();
  await expect(bot.send("5", "hi")).resolves.toMatchObject({ text: "hi" });
});

test("stops for good when the server says the key was revoked", async () => {
  const error = new Promise((resolve) => bot.once("error", resolve));
  await bot.start();
  const connections = vi.fn();
  sockets.on("connection", connections);
  for (const socket of live) {
    write(socket, 0n, refuse("session_revoked"));
    socket.close(4003);
  }
  await expect(error).resolves.toMatchObject({ code: "invalid_token" });
  await new Promise((resolve) => setTimeout(resolve, 1500));
  expect(connections).not.toHaveBeenCalled();
});

test("reconnects after a frame it can't read", async () => {
  const reasons: string[] = [];
  bot.on("disconnect", (reason: RiftnetError) => reasons.push(reason.code));
  await bot.start();
  for (const socket of live) socket.send(Buffer.from([0xff, 0xff, 0xff]));
  await vi.waitFor(() => expect(reasons).toEqual(["bad_reply"]));
  await expect(bot.send("5", "back")).resolves.toMatchObject({ text: "back" });
});

test("checks IDs and message size before sending", async () => {
  await bot.start();
  await expect(bot.send("general", "hi")).rejects.toMatchObject({ code: "invalid_id" });
  await expect(bot.history("-1")).rejects.toMatchObject({ code: "invalid_id" });
  await expect(bot.channels("1/../2")).rejects.toMatchObject({ code: "invalid_id" });
  await expect(bot.send("5", "   ")).rejects.toMatchObject({ code: "invalid_message" });
  await expect(bot.send("5", "x".repeat(8193))).rejects.toMatchObject({ code: "invalid_message" });
  await expect(bot.send("5", "x".repeat(8192))).resolves.toBeDefined();
  expect(sent).toHaveLength(1);
});

test("waiting for a rate limit does not use up retries", async () => {
  await bot.start();
  let limited = 0;
  answerSend = (message) => (++limited <= 7 ? refuse("rate_limited", 1n) : echo(message));
  await expect(bot.send("5", "hi")).resolves.toMatchObject({ text: "hi" });
  expect(sent).toHaveLength(8);
});

test("does not resend after a real error, even if the socket then closes", async () => {
  await bot.start();
  answerSend = (_, socket) => {
    answerSend = echo;
    setTimeout(() => socket.close(1012), 0);
    return refuse("not_found");
  };
  await expect(bot.send("5", "hi")).rejects.toMatchObject({ code: "not_found" });
  expect(sent).toHaveLength(1);
});

test("stop cancels a connection that is still opening", async () => {
  const stuck = createServer();
  stuck.on("upgrade", () => {});
  stuck.listen(0, "127.0.0.1");
  await once(stuck, "listening");
  const slow = new Bot({
    token: TOKEN,
    apiUrl: `http://127.0.0.1:${(stuck.address() as AddressInfo).port}`,
  });
  const starting = slow.start();
  await new Promise((resolve) => setTimeout(resolve, 100));
  const began = Date.now();
  slow.stop();
  await expect(starting).rejects.toMatchObject({ code: "stopped" });
  expect(Date.now() - began).toBeLessThan(1000);
  stuck.closeAllConnections();
  stuck.close();
});

test("does not show the key when logged", () => {
  expect(inspect(bot, { depth: 5, showHidden: true })).not.toContain(TOKEN);
});
