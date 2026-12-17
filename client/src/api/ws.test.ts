import { create, fromBinary, toBinary } from "@bufbuild/protobuf";
import { expect, it, vi } from "vitest";

import { type Envelope, EnvelopeSchema } from "../gen/v1/envelope_pb";
import { WsClient } from "./ws";

vi.mock("../platform", () => ({ platform: { wsUrl: "ws://localhost" } }));

it("encodes nested request fields, defaults and fire-and-forget messages", async () => {
  const sent: Envelope[] = [];
  class Socket extends EventTarget {
    static OPEN = 1;
    readyState = Socket.OPEN;
    onmessage?: (event: MessageEvent<Uint8Array>) => void;
    constructor() {
      super();
      queueMicrotask(() => this.dispatchEvent(new Event("open")));
    }
    send(bytes: Uint8Array) {
      const frame = fromBinary(EnvelopeSchema, bytes);
      sent.push(frame);
      if (!frame.id) return;
      const reply = create(EnvelopeSchema, {
        id: frame.id,
        payload: { case: "authOk", value: {} },
      });
      const data = toBinary(EnvelopeSchema, reply);
      queueMicrotask(() => this.onmessage?.(new MessageEvent("message", { data })));
    }
  }

  vi.stubGlobal("WebSocket", Socket);
  try {
    const { ws } = await WsClient.connect("token");
    const conversationId = 9007199254740993n;
    await ws.request({ case: "sendMessage", value: { conversationId, attachmentIds: [9n] } });
    ws.notify({ case: "startTyping", value: { conversationId } });

    expect(sent).toMatchObject([
      { id: 1n, payload: { case: "authenticate", value: { accessToken: "token" } } },
      {
        id: 2n,
        payload: {
          case: "sendMessage",
          value: { conversationId, attachmentIds: [9n], replyTo: 0n },
        },
      },
      { id: 0n, payload: { case: "startTyping", value: { conversationId } } },
    ]);
  } finally {
    vi.unstubAllGlobals();
  }
});
