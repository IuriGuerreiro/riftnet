import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";

import { type Call, CallSession } from "./call.js";
import { Connection, type Payload } from "./connection.js";
import { RiftnetError } from "./error.js";
import type { Call as CallState } from "./gen/v1/calls_pb.js";
import type { ChannelMessage } from "./gen/v1/messages_pb.js";

const DEFAULT_API_URL = "https://api.riftnet.app";
const MAX_RETRY_MS = 30_000;
const STABLE_AFTER_MS = 60_000;
const REQUEST_ATTEMPTS = 5;
const RATE_LIMIT_WAIT_MS = 15_000;
const HTTP_TIMEOUT_MS = 15_000;
const MAX_TEXT_BYTES = 8192;
const MAX_ID = 2n ** 64n - 1n;
// INVARIANT: below the server's 24-hour nonce memory, so a late retry can't post twice.
const GIVE_UP_AFTER_MS = 23 * 60 * 60 * 1000;
const KEY_GONE = new Set(["invalid_token", "session_revoked"]);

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
  call: [call: Call];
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
  readonly #token: string;
  private readonly prefix: string;
  private readonly apiUrl: string;
  private readonly commands = new Map<string, CommandHandler>();
  private readonly calls = new Map<string, CallSession>();
  private run: Run | undefined;
  private me: BotInfo | undefined;

  constructor({ token, prefix = "!", apiUrl = DEFAULT_API_URL }: BotOptions) {
    super({ captureRejections: true });
    if (!token) throw new RiftnetError("missing_token", "Pass the bot's API key as `token`");
    this.#token = token;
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
    const id = toId(channelId, "channelId");
    const size = byteSize(text);
    if (size === 0 || size > MAX_TEXT_BYTES) {
      throw new RiftnetError("invalid_message", "Message must be 1–8192 bytes");
    }
    const reply = await this.request({
      case: "sendChannelMessage",
      value: { channelId: id, text, nonce: randomUUID() },
    });
    if (reply.case !== "channelMessage") throw unexpectedReply();
    return this.toMessage(reply.value);
  }

  async history(channelId: string, beforeId = "0"): Promise<Message[]> {
    const reply = await this.request({
      case: "getChannelHistory",
      value: { channelId: toId(channelId, "channelId"), beforeId: toId(beforeId, "beforeId") },
    });
    if (reply.case !== "channelHistory") throw unexpectedReply();
    return reply.value.messages.map((message) => this.toMessage(message));
  }

  async servers(): Promise<Server[]> {
    const servers = (await this.get("/bot/servers")) as Server[];
    return servers.map(({ id, name }) => ({ id, name }));
  }

  async channels(serverId: string): Promise<Channel[]> {
    const id = toId(serverId, "serverId");
    const channels = (await this.get(`/bot/servers/${id}/channels`)) as Channel[];
    return channels.map(({ id, name }) => ({ id, name }));
  }

  private async stayOnline(run: Run) {
    const { signal } = run.stop;
    let failures = 0;
    while (!signal.aborted) {
      const startedAt = Date.now();
      const reason = await this.session(run).catch(toRiftnetError);
      if (run.stop.signal.aborted) return;
      if (KEY_GONE.has(reason.code)) {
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
    const connection = await Connection.open(
      `${this.apiUrl.replace(/^http/, "ws")}/ws`,
      {
        onPush: (payload) => {
          if (!run.stop.signal.aborted) this.receive(payload);
        },
        onClose: () => {
          if (!signedIn || run.stop.signal.aborted) return;
          run.ready = pendingReady();
          for (const call of this.calls.values()) call.reconnect();
        },
      },
      run.stop.signal,
    );
    run.connection = connection;
    try {
      run.stop.signal.throwIfAborted();
      const reply = await connection.request({
        case: "authenticate",
        value: { accessToken: this.#token },
      });
      if (reply.case !== "authOk" || !reply.value.user) throw unexpectedReply();
      const me = { id: reply.value.user.id.toString(), name: reply.value.user.displayName };
      this.me = me;
      // INVARIANT: the server answers this ping only after it subscribed the bot to new messages.
      await connection.request({ case: "ping", value: {} });
      run.stop.signal.throwIfAborted();
      if (!connection.isOpen) return await connection.closed;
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
    for (const call of this.calls.values()) call.end();
  }

  private async request(payload: Parameters<Connection["request"]>[0]): Promise<Payload> {
    const { run } = this;
    if (!run) throw stopped();
    const giveUpAt = Date.now() + GIVE_UP_AFTER_MS;
    let attempts = 0;
    for (;;) {
      const connection = await run.ready.promise;
      if (Date.now() > giveUpAt) throw tooLate();
      try {
        return await connection.request(payload);
      } catch (error) {
        const { signal } = run.stop;
        if (signal.aborted) throw stopped();
        if (!(error instanceof RiftnetError)) throw error;
        if (error.code === "rate_limited") {
          const wait = error.retryAfterMs || RATE_LIMIT_WAIT_MS;
          if (Date.now() + wait > giveUpAt) throw error;
          await sleep(wait, undefined, { signal }).catch(() => {
            throw stopped();
          });
          continue;
        }
        const retryable = error.code === "timeout" || connection.closedBecause(error);
        if (!retryable || ++attempts === REQUEST_ATTEMPTS) throw error;
      }
    }
  }

  private async get(path: string): Promise<unknown> {
    const response = await fetch(this.apiUrl + path, {
      headers: { authorization: `Bearer ${this.#token}` },
      signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
    }).catch((error: unknown) => {
      throw error instanceof Error && error.name === "TimeoutError"
        ? new RiftnetError("timeout", "Riftnet took too long to answer")
        : new RiftnetError("connect_failed", `Can't reach ${this.apiUrl}`);
    });
    if (response.ok) {
      return response.json().catch(() => {
        throw unexpectedReply();
      });
    }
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
    if (payload.case === "callIncoming" && payload.value.call) this.invited(payload.value.call);
    if (payload.case === "callUpdated" && payload.value.call) {
      this.calls.get(payload.value.call.id.toString())?.update(payload.value.call);
    }
    if (payload.case === "callEnded") this.calls.get(payload.value.callId.toString())?.end();
    if (payload.case !== "channelMessage") return;
    const message = this.toMessage(payload.value);
    if (message.author.id === this.me?.id) return;
    this.notify(() => this.emit("message", message));
    if (message.author.isBot || !message.text.startsWith(this.prefix)) return;
    const [name = "", ...args] = message.text.slice(this.prefix.length).trim().split(/\s+/);
    const handler = this.commands.get(name.toLowerCase());
    if (handler) this.notify(() => handler({ message, args, reply: message.reply }));
  }

  private invited(state: CallState) {
    const id = state.id.toString();
    if (!this.me || this.calls.has(id)) return;
    const call = new CallSession(state, this.me.id, {
      request: (payload) => this.request(payload),
      notify: (callback) => {
        this.notify(callback);
      },
      ended: () => this.calls.delete(id),
    });
    this.calls.set(id, call);
    this.notify(() => this.emit("call", call));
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
      .catch((error: unknown) => {
        const wasStopped = !this.run && error instanceof RiftnetError && error.code === "stopped";
        if (!wasStopped) this.emit("error", error);
      });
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

function tooLate() {
  return new RiftnetError("timeout", "Riftnet could not be reached for too long");
}

function byteSize(text: unknown) {
  return typeof text === "string" ? Buffer.byteLength(text.trim()) : 0;
}

function toId(value: unknown, name: string): bigint {
  if (typeof value === "string" && /^\d{1,20}$/.test(value) && BigInt(value) <= MAX_ID) {
    return BigInt(value);
  }
  throw new RiftnetError("invalid_id", `${name} must be an ID made of digits, like "123"`);
}

function toRiftnetError(error: unknown) {
  return error instanceof RiftnetError ? error : new RiftnetError("unknown", String(error));
}
