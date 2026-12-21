import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";

import { Connection, type Payload } from "./connection.js";
import { RiftnetError } from "./error.js";
import type { ChannelMessage } from "./gen/v1/messages_pb.js";

const DEFAULT_API_URL = "https://api.riftnet.app";
const MAX_RETRY_MS = 30_000;
const STABLE_AFTER_MS = 60_000;
const REQUEST_ATTEMPTS = 5;
const RATE_LIMIT_WAIT_MS = 15_000;
const HTTP_TIMEOUT_MS = 15_000;

export interface BotOptions {
  token: string;
  prefix?: string;
  apiUrl?: string;
}

export interface BotInfo {
  id: string;
  name: string;
}

export interface Server {
  id: string;
  name: string;
}

export interface Channel {
  id: string;
  name: string;
}

export interface Message {
  id: string;
  channelId: string;
  author: { id: string; name: string; isBot: boolean };
  text: string;
  reply: (text: string) => Promise<Message>;
}

export interface CommandContext {
  message: Message;
  args: string[];
  reply: (text: string) => Promise<Message>;
}

export interface BotEvents {
  ready: [bot: BotInfo];
  message: [message: Message];
  serverRemoved: [serverId: string];
  disconnect: [reason: RiftnetError];
  error: [error: unknown];
}

type CommandHandler = (context: CommandContext) => unknown;

interface Run {
  stop: AbortController;
  ready: PromiseWithResolvers<Connection>;
  connection?: Connection;
  started: boolean;
}

export class Bot extends EventEmitter<BotEvents> {
  private readonly token: string;
  private readonly prefix: string;
  private readonly apiUrl: string;
  private readonly commands = new Map<string, CommandHandler>();
  private run: Run | undefined;
  private me: BotInfo | undefined;

  constructor({ token, prefix = "!", apiUrl = DEFAULT_API_URL }: BotOptions) {
    super({ captureRejections: true });
    if (!token) throw new RiftnetError("missing_token", "Pass the bot's API key as `token`");
    this.token = token;
    this.prefix = prefix;
    this.apiUrl = apiUrl.replace(/\/+$/, "");
  }

  command(name: string, handler: CommandHandler): this {
    this.commands.set(name.toLowerCase(), handler);
    return this;
  }

  async start(): Promise<void> {
    if (this.run) throw new RiftnetError("already_started", "The bot is already running");
    const run: Run = { stop: new AbortController(), ready: pendingReady(), started: false };
    this.run = run;
    const firstReady = run.ready.promise;
    void this.stayOnline(run);
    await firstReady;
  }

  stop(): void {
    if (this.run) this.end(this.run, stopped());
  }

  async send(channelId: string, text: string): Promise<Message> {
    const reply = await this.request({
      case: "sendChannelMessage",
      value: { channelId: BigInt(channelId), text, nonce: randomUUID() },
    });
    if (reply.case !== "channelMessage") throw unexpectedReply();
    return this.toMessage(reply.value);
  }

  async history(channelId: string, beforeId = "0"): Promise<Message[]> {
    const reply = await this.request({
      case: "getChannelHistory",
      value: { channelId: BigInt(channelId), beforeId: BigInt(beforeId) },
    });
    if (reply.case !== "channelHistory") throw unexpectedReply();
    return reply.value.messages.map((message) => this.toMessage(message));
  }

  async servers(): Promise<Server[]> {
    const servers = (await this.get("/bot/servers")) as Server[];
    return servers.map(({ id, name }) => ({ id, name }));
  }

  async channels(serverId: string): Promise<Channel[]> {
    return (await this.get(`/bot/servers/${encodeURIComponent(serverId)}/channels`)) as Channel[];
  }

  private async stayOnline(run: Run) {
    const { signal } = run.stop;
    let failures = 0;
    while (!signal.aborted) {
      const startedAt = Date.now();
      const reason = await this.session(run).catch(toRiftnetError);
      if (run.stop.signal.aborted) return;
      if (reason.code === "invalid_token") {
        const error = badKey();
        this.end(run, error);
        if (run.started) this.notify(() => this.emit("error", error));
        return;
      }
      this.notify(() => this.emit("disconnect", reason));
      failures = Date.now() - startedAt > STABLE_AFTER_MS ? 1 : failures + 1;
      const wait = Math.min(MAX_RETRY_MS, 500 * 2 ** failures) * (0.5 + Math.random() / 2);
      await sleep(wait, undefined, { signal }).catch(() => {});
    }
  }

  private async session(run: Run): Promise<RiftnetError> {
    let signedIn = false;
    const connection = await Connection.open(`${this.apiUrl.replace(/^http/, "ws")}/ws`, {
      onPush: (payload) => this.receive(payload),
      onClose: () => {
        if (signedIn && !run.stop.signal.aborted) run.ready = pendingReady();
      },
    });
    run.connection = connection;
    try {
      run.stop.signal.throwIfAborted();
      const reply = await connection.request({
        case: "authenticate",
        value: { accessToken: this.token },
      });
      if (reply.case !== "authOk" || !reply.value.user) throw unexpectedReply();
      const me = { id: reply.value.user.id.toString(), name: reply.value.user.displayName };
      this.me = me;
      // INVARIANT: the server answers this ping only after it subscribed the bot to new messages.
      await connection.request({ case: "ping", value: {} });
      signedIn = true;
      run.started = true;
      run.ready.resolve(connection);
      this.notify(() => this.emit("ready", me));
      return await connection.closed;
    } finally {
      connection.close();
    }
  }

  private end(run: Run, reason: RiftnetError) {
    this.run = undefined;
    run.stop.abort();
    run.ready.reject(reason);
    run.connection?.close();
  }

  private async request(payload: Parameters<Connection["request"]>[0]): Promise<Payload> {
    const { run } = this;
    if (!run) throw stopped();
    for (let attempt = 1; ; attempt++) {
      const connection = await run.ready.promise;
      try {
        return await connection.request(payload);
      } catch (error) {
        const { signal } = run.stop;
        if (signal.aborted) throw stopped();
        if (!(error instanceof RiftnetError) || attempt === REQUEST_ATTEMPTS) throw error;
        if (error.code === "rate_limited") {
          await sleep(error.retryAfterMs || RATE_LIMIT_WAIT_MS, undefined, { signal }).catch(() => {
            throw stopped();
          });
        } else if (error.code !== "timeout" && connection.isOpen) {
          throw error;
        }
      }
    }
  }

  private async get(path: string): Promise<unknown> {
    const response = await fetch(this.apiUrl + path, {
      headers: { authorization: `Bearer ${this.token}` },
      signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
    }).catch((error: unknown) => {
      throw error instanceof Error && error.name === "TimeoutError"
        ? new RiftnetError("timeout", "Riftnet took too long to answer")
        : new RiftnetError("connect_failed", `Can't reach ${this.apiUrl}`);
    });
    if (response.ok) return response.json();
    if (response.status === 401) throw badKey();
    const body = (await response.json().catch(() => ({}))) as { code?: string; message?: string };
    throw new RiftnetError(
      body.code ?? "http_error",
      body.message ?? `Riftnet answered ${response.status}`,
    );
  }

  private receive(payload: Payload) {
    if (payload.case === "serverRemoved") {
      const serverId = payload.value.serverId.toString();
      this.notify(() => this.emit("serverRemoved", serverId));
    }
    if (payload.case !== "channelMessage") return;
    const message = this.toMessage(payload.value);
    if (message.author.id === this.me?.id) return;
    this.notify(() => this.emit("message", message));
    if (message.author.isBot || !message.text.startsWith(this.prefix)) return;
    const [name = "", ...args] = message.text.slice(this.prefix.length).trim().split(/\s+/);
    const handler = this.commands.get(name.toLowerCase());
    if (handler) this.notify(() => handler({ message, args, reply: message.reply }));
  }

  private toMessage(message: ChannelMessage): Message {
    const channelId = message.channelId.toString();
    return {
      id: message.id.toString(),
      channelId,
      author: {
        id: message.authorId.toString(),
        name: message.authorName,
        isBot: message.authorIsBot,
      },
      text: message.text,
      reply: (text) => this.send(channelId, text),
    };
  }

  private notify(callback: () => unknown) {
    void Promise.resolve()
      .then(callback)
      .catch((error: unknown) => this.emit("error", error));
  }
}

function pendingReady() {
  const ready = Promise.withResolvers<Connection>();
  ready.promise.catch(() => {});
  return ready;
}

function badKey() {
  return new RiftnetError("invalid_token", "This API key is wrong or was revoked");
}

function stopped() {
  return new RiftnetError("stopped", "The bot is not running");
}

function unexpectedReply() {
  return new RiftnetError("bad_reply", "Riftnet sent an unexpected answer");
}

function toRiftnetError(error: unknown) {
  return error instanceof RiftnetError ? error : new RiftnetError("unknown", String(error));
}
