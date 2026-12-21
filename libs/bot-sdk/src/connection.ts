import { create, fromBinary, type MessageInitShape, toBinary } from "@bufbuild/protobuf";

import { RiftnetError } from "./error.js";
import { type Envelope, EnvelopeSchema } from "./gen/v1/envelope_pb.js";

type Outgoing = NonNullable<MessageInitShape<typeof EnvelopeSchema>["payload"]>;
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
  readonly closed: Promise<RiftnetError>;

  private constructor(
    private ws: WebSocket,
    { onPush, onClose }: ConnectionHooks,
  ) {
    this.closed = new Promise((resolve) => {
      ws.addEventListener("close", () => {
        clearInterval(this.ping);
        // INVARIANT: onClose runs before requests fail, so a retry never picks this connection again.
        onClose();
        for (const { reject, timer } of this.waiting.values()) {
          clearTimeout(timer);
          reject(this.closeReason);
        }
        this.waiting.clear();
        resolve(this.closeReason);
      });
    });
    ws.addEventListener("message", (event) => {
      this.receive(new Uint8Array(event.data as ArrayBuffer), onPush);
    });
    this.ping = setInterval(() => {
      this.request({ case: "ping", value: {} }).catch(() => ws.close());
    }, PING_EVERY_MS);
  }

  static async open(url: string, hooks: ConnectionHooks): Promise<Connection> {
    const ws = new WebSocket(url);
    ws.binaryType = "arraybuffer";
    await new Promise<void>((resolve, reject) => {
      const fail = () => {
        clearTimeout(timer);
        reject(new RiftnetError("connect_failed", `Can't reach ${url}`));
      };
      const timer = setTimeout(() => {
        fail();
        ws.close();
      }, OPEN_TIMEOUT_MS);
      ws.addEventListener("error", fail, { once: true });
      ws.addEventListener("close", fail, { once: true });
      ws.addEventListener(
        "open",
        () => {
          clearTimeout(timer);
          resolve();
        },
        { once: true },
      );
    });
    return new Connection(ws, hooks);
  }

  request(payload: Outgoing): Promise<Payload> {
    if (!this.isOpen) return this.closed.then((reason) => Promise.reject(reason));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        reject(new RiftnetError("timeout", "Riftnet took too long to answer"));
      }, REPLY_TIMEOUT_MS);
      this.waiting.set(id, { resolve, reject, timer });
      this.ws.send(toBinary(EnvelopeSchema, create(EnvelopeSchema, { id, payload })));
    });
  }

  get isOpen() {
    return this.ws.readyState === WebSocket.OPEN;
  }

  close() {
    this.ws.close();
  }

  private receive(bytes: Uint8Array, onPush: (payload: Payload) => void) {
    const { id, payload } = fromBinary(EnvelopeSchema, bytes);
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
      else onPush(payload);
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
