import { create, fromBinary, type MessageInitShape, toBinary } from "@bufbuild/protobuf";

import { type Envelope, EnvelopeSchema } from "../gen/v1/envelope_pb";
import type { User } from "../gen/v1/users_pb";
import { platform } from "../platform";

type Outgoing = NonNullable<MessageInitShape<typeof EnvelopeSchema>["payload"]>;
type Payload = Envelope["payload"];
export type RequestArgs<T = Outgoing> = T extends { case: infer K extends string; value: infer V }
  ? [kind: K, value: V]
  : never;

export function createEnvelope(id: bigint, ...[kind, value]: RequestArgs) {
  // INVARIANT: RequestArgs pairs each case with its fields before destructuring loses that link.
  return create(EnvelopeSchema, { id, payload: { case: kind, value } as Outgoing });
}

export class WsError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export class WsClient {
  private nextId = 1n;
  private pending = new Map<
    bigint,
    { resolve: (p: Payload) => void; reject: (e: Error) => void }
  >();
  onPush: (payload: Payload) => void = () => {};
  private pushListeners = new Set<(payload: Payload) => void>();
  onClose: (code: number) => void = () => {};

  private constructor(private ws: WebSocket) {
    ws.binaryType = "arraybuffer";
    ws.onmessage = (ev) => this.receive(new Uint8Array(ev.data as ArrayBuffer));
    ws.onclose = (ev) => {
      for (const p of this.pending.values()) p.reject(new WsError("closed", "Connection closed"));
      this.pending.clear();
      this.onClose(ev.code);
    };
  }

  static async connect(
    accessToken: string,
    url = platform.wsUrl,
  ): Promise<{ ws: WsClient; user: User | undefined }> {
    const socket = new WebSocket(url);
    await new Promise<void>((res, rej) => {
      socket.addEventListener("open", () => res(), { once: true });
      socket.addEventListener(
        "error",
        () => rej(new WsError("connect_failed", "Can't reach the server")),
        { once: true },
      );
    });
    const ws = new WsClient(socket);
    return { ws, user: await ws.authenticate(accessToken) };
  }

  async authenticate(accessToken: string) {
    const reply = await this.request("authenticate", { accessToken });
    if (reply.case !== "authOk") throw new WsError("bad_reply", "Unexpected server response");
    return reply.value.user;
  }

  request(...args: RequestArgs): Promise<Payload> {
    const id = this.nextId++;
    this.ws.send(toBinary(EnvelopeSchema, createEnvelope(id, ...args)));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }

  notify(...args: RequestArgs) {
    if (this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(toBinary(EnvelopeSchema, createEnvelope(0n, ...args)));
  }

  addPushListener(listener: (payload: Payload) => void): () => void {
    this.pushListeners.add(listener);
    return () => this.pushListeners.delete(listener);
  }

  close() {
    this.ws.close();
  }

  private receive(bytes: Uint8Array) {
    const env = fromBinary(EnvelopeSchema, bytes);
    const waiting = this.pending.get(env.id);
    if (!waiting) {
      this.onPush(env.payload);
      for (const listener of this.pushListeners) listener(env.payload);
      return;
    }
    this.pending.delete(env.id);
    if (env.payload.case === "error")
      waiting.reject(new WsError(env.payload.value.code, env.payload.value.message));
    else waiting.resolve(env.payload);
  }
}
