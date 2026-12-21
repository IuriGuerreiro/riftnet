import { create, fromBinary, type MessageInitShape, toBinary } from "@bufbuild/protobuf";

import { RiftnetError } from "./error.js";
import { type Envelope, EnvelopeSchema } from "./gen/v1/envelope_pb.js";

export type Outgoing = NonNullable<MessageInitShape<typeof EnvelopeSchema>["payload"]>;
export type Payload = Envelope["payload"];

const OPEN_TIMEOUT_MS = 10_000;
const REPLY_TIMEOUT_MS = 15_000;
const PING_EVERY_MS = 30_000;

interface Waiting {
  resolve: (payload: Payload) => void;
  reject: (error: RiftnetError) => void;
  timer: NodeJS.Timeout;
}

interface ConnectionHooks {
  onPush: (payload: Payload) => void;
  onClose: () => void;
}

export class Connection {
  private nextId = 1n;
  private waiting = new Map<bigint, Waiting>();
  private closeReason = new RiftnetError("closed", "The connection closed");
  private ping: NodeJS.Timeout;
  private ended = false;
  private resolveClosed!: (reason: RiftnetError) => void;
  readonly closed: Promise<RiftnetError>;

  private constructor(
    private ws: WebSocket,
    private hooks: ConnectionHooks,
  ) {
    this.closed = new Promise((resolve) => (this.resolveClosed = resolve));
    ws.addEventListener("close", () => this.end());
    ws.addEventListener("message", (event) => {
      this.receive(new Uint8Array(event.data as ArrayBuffer));
    });
    this.ping = setInterval(() => {
      this.request({ case: "ping", value: {} }).catch(() => this.close());
    }, PING_EVERY_MS);
  }

  static async open(url: string, hooks: ConnectionHooks, signal: AbortSignal): Promise<Connection> {
    signal.throwIfAborted();
    const ws = new WebSocket(url);
    ws.binaryType = "arraybuffer";
    await new Promise<void>((resolve, reject) => {
      const finish = (error?: RiftnetError) => {
        clearTimeout(timer);
        signal.removeEventListener("abort", abort);
        if (error) {
          ws.close();
          reject(error);
        } else {
          resolve();
        }
      };
      const fail = () => {
        finish(new RiftnetError("connect_failed", `Can't reach ${url}`));
      };
      const abort = () => {
        finish(new RiftnetError("stopped", "The bot is not running"));
      };
      const timer = setTimeout(fail, OPEN_TIMEOUT_MS);
      signal.addEventListener("abort", abort, { once: true });
      ws.addEventListener("error", fail, { once: true });
      ws.addEventListener("close", fail, { once: true });
      ws.addEventListener("open", () => finish(), { once: true });
    });
    return new Connection(ws, hooks);
  }

  request(payload: Outgoing): Promise<Payload> {
    if (!this.isOpen) return this.closed.then((reason) => Promise.reject(reason));
    const id = this.nextId++;
    const bytes = toBinary(EnvelopeSchema, create(EnvelopeSchema, { id, payload }));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        reject(new RiftnetError("timeout", "Riftnet took too long to answer"));
      }, REPLY_TIMEOUT_MS);
      this.waiting.set(id, { resolve, reject, timer });
      this.ws.send(bytes);
    });
  }

  get isOpen() {
    return !this.ended && this.ws.readyState === WebSocket.OPEN;
  }

  closedBecause(error: unknown) {
    return this.ended && error === this.closeReason;
  }

  close() {
    this.end();
    this.ws.close();
  }

  private end() {
    if (this.ended) return;
    this.ended = true;
    clearInterval(this.ping);
    // INVARIANT: onClose runs before requests fail, so a retry never picks this connection again.
    this.hooks.onClose();
    for (const { reject, timer } of this.waiting.values()) {
      clearTimeout(timer);
      reject(this.closeReason);
    }
    this.waiting.clear();
    this.resolveClosed(this.closeReason);
  }

  private receive(bytes: Uint8Array) {
    let envelope: Envelope;
    try {
      envelope = fromBinary(EnvelopeSchema, bytes);
    } catch {
      this.closeReason = new RiftnetError("bad_reply", "Riftnet sent an unexpected answer");
      this.close();
      return;
    }
    const { id, payload } = envelope;
    const error =
      payload.case === "error"
        ? new RiftnetError(
            payload.value.code,
            payload.value.message,
            Number(payload.value.retryAfterMs),
          )
        : undefined;
    if (id === 0n) {
      // INVARIANT: the server sends the reason as an error with id 0 right before it closes.
      if (error) this.closeReason = error;
      else this.hooks.onPush(payload);
      return;
    }
    const waiting = this.waiting.get(id);
    if (!waiting) return;
    this.waiting.delete(id);
    clearTimeout(waiting.timer);
    if (error) waiting.reject(error);
    else waiting.resolve(payload);
  }
}
