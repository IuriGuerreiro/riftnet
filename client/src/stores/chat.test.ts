import { create } from "@bufbuild/protobuf";
import { describe, expect, it } from "vitest";

import type { WsClient } from "../api/ws";
import type { Envelope } from "../gen/v1/envelope_pb";
import { HistorySchema, MessageAckSchema, MessageSchema } from "../gen/v1/messages_pb";
import { type ChatMessage, replyTarget, useChat } from "./chat";

type Payload = Envelope["payload"];

const msg = (id: bigint, text = "hi"): ChatMessage => ({ id, seq: id, authorId: 1n, text });

function fakeWs(answer: (p: Payload) => Payload) {
  const sent: Payload[] = [];
  const ws = {
    onPush: () => {},
    request: (p: Payload) => {
      sent.push(p);
      return Promise.resolve(answer(p));
    },
  } as unknown as WsClient;
  return { ws, sent };
}

describe("replyTarget", () => {
  it("finds a loaded original", () => {
    expect(replyTarget([msg(1n), msg(2n)], [], 2n)).toEqual({ state: "loaded", message: msg(2n) });
  });
  it("says deleted when we saw it go", () => {
    expect(replyTarget([msg(1n)], [5n], 5n)).toEqual({ state: "deleted" });
  });
  it("says missing when not loaded yet", () => {
    expect(replyTarget([msg(1n)], undefined, 5n)).toEqual({ state: "missing" });
  });
});

describe("chat store replies", () => {
  it("sends reply_to, then clears the reply bar", async () => {
    const { ws, sent } = fakeWs(() => ({
      case: "messageAck",
      value: create(MessageAckSchema, {
        message: create(MessageSchema, { id: 9n, seq: 2n, conversationId: 7n, replyTo: 3n }),
      }),
    }));
    useChat.setState({ selected: 7n, replyingTo: 3n, messages: {}, lastSeq: {} });

    await useChat.getState().send(ws, 1n, "re");

    const req = sent[0];
    expect(req?.case === "sendMessage" && req.value.replyTo).toBe(3n);
    expect(useChat.getState().replyingTo).toBeNull();
    expect(useChat.getState().messages["7"]?.[0]?.replyTo).toBe(3n);
  });

  it("sends to another conversation without touching the reply bar", async () => {
    const { ws, sent } = fakeWs(() => ({
      case: "messageAck",
      value: create(MessageAckSchema, {
        message: create(MessageSchema, { id: 9n, seq: 2n, conversationId: 8n }),
      }),
    }));
    useChat.setState({ selected: 7n, replyingTo: 3n, messages: {}, lastSeq: {} });

    await useChat.getState().send(ws, 1n, "", [5n], 8n);

    const req = sent[0];
    expect(req?.case === "sendMessage" && req.value.conversationId).toBe(8n);
    expect(req?.case === "sendMessage" && req.value.replyTo).toBe(0n);
    expect(req?.case === "sendMessage" && req.value.attachmentIds).toEqual([5n]);
    expect(useChat.getState().replyingTo).toBe(3n);
  });

  it("sends a reply to its own chat after switching to another one", async () => {
    const { ws, sent } = fakeWs(() => ({
      case: "messageAck",
      value: create(MessageAckSchema, {
        message: create(MessageSchema, { id: 9n, seq: 2n, conversationId: 8n, replyTo: 3n }),
      }),
    }));
    useChat.setState({ selected: 7n, replyingTo: 4n, messages: {}, lastSeq: {}, deleted: {} });

    await useChat.getState().send(ws, 1n, "re", [5n], 8n, 3n);

    const req = sent[0];
    expect(req?.case === "sendMessage" && req.value.conversationId).toBe(8n);
    expect(req?.case === "sendMessage" && req.value.replyTo).toBe(3n);
    expect(useChat.getState().replyingTo).toBe(4n);
    expect(useChat.getState().messages["7"]).toBeUndefined();
  });

  it("clears the reply bar it sent, and drops a reply to a deleted message", async () => {
    const { ws, sent } = fakeWs(() => ({ case: "messageAck", value: create(MessageAckSchema) }));
    useChat.setState({
      selected: 7n,
      replyingTo: 3n,
      messages: {},
      lastSeq: {},
      deleted: { "7": [4n] },
    });

    await useChat.getState().send(ws, 1n, "re", [], 7n, 3n);
    await useChat.getState().send(ws, 1n, "re", [], 7n, 4n);

    expect(useChat.getState().replyingTo).toBeNull();
    expect(sent.map((p) => p.case === "sendMessage" && p.value.replyTo)).toEqual([3n, 0n]);
  });

  it("loadUntil pages back until the original shows up", async () => {
    const { ws, sent } = fakeWs(() => ({
      case: "history",
      value: create(HistorySchema, {
        messages: [create(MessageSchema, { id: 4n, seq: 4n, conversationId: 7n })],
      }),
    }));
    useChat.setState({ messages: { "7": [msg(10n)] }, deleted: {} });

    expect(await useChat.getState().loadUntil(ws, 7n, 4n)).toBe(true);
    expect(sent).toHaveLength(1);
  });
});

describe("failed sends keep their place in time", () => {
  const ack = (id: bigint, seq: bigint, content?: Uint8Array): Payload => ({
    case: "messageAck",
    value: create(MessageAckSchema, {
      message: create(MessageSchema, { id, seq, conversationId: 7n, content }),
    }),
  });

  function rateLimitedThenOk() {
    let next = 3n;
    let failNext = true;
    const sent: Payload[] = [];
    const ws = {
      onPush: () => {},
      request: (p: Payload) => {
        sent.push(p);
        if (failNext) return Promise.reject(new Error("rate limited"));
        const seq = next++;
        const content = p.case === "sendMessage" ? p.value.content : undefined;
        return Promise.resolve(ack(seq * 10n, seq, content));
      },
    } as unknown as WsClient;
    return { ws, sent, ok: () => (failNext = false) };
  }

  const texts = () => (useChat.getState().messages["7"] ?? []).map((m) => m.text);

  it("puts later successful sends below an earlier failure", async () => {
    useChat.setState({
      selected: 7n,
      replyingTo: null,
      messages: { "7": [msg(1n, "a"), msg(2n, "b")] },
      lastSeq: { "7": 2n },
    });
    const { ws, ok } = rateLimitedThenOk();

    await useChat.getState().send(ws, 1n, "failed");
    ok();
    await useChat.getState().send(ws, 1n, "later");

    expect(texts()).toEqual(["a", "b", "failed", "later"]);
    expect(useChat.getState().messages["7"]?.[2]?.failed).toBe(true);
  });

  it("retry moves the message to its server slot without a duplicate", async () => {
    const { ws, sent, ok } = rateLimitedThenOk();
    useChat.setState({ messages: { "7": [msg(1n, "a")] }, lastSeq: { "7": 2n } });
    await useChat.getState().send(ws, 1n, "failed");
    ok();
    await useChat.getState().send(ws, 1n, "later");
    const nonce = useChat.getState().messages["7"]?.find((m) => m.failed)?.nonce ?? "";

    await useChat.getState().retry(ws, nonce);

    expect(texts()).toEqual(["a", "later", "failed"]);
    const list = useChat.getState().messages["7"] ?? [];
    expect(list.some((m) => m.failed === true)).toBe(false);
    expect(list.some((m) => m.pending === true)).toBe(false);
    const nonces = sent.map((p) => (p.case === "sendMessage" ? p.value.nonce : ""));
    expect(nonces.filter((n) => n === nonce)).toHaveLength(2);
  });

  it("dismiss drops a failed message", async () => {
    const { ws } = rateLimitedThenOk();
    useChat.setState({ messages: { "7": [msg(1n, "a")] }, lastSeq: { "7": 1n } });
    await useChat.getState().send(ws, 1n, "failed");
    const nonce = useChat.getState().messages["7"]?.find((m) => m.failed)?.nonce ?? "";

    useChat.getState().dismiss(nonce);

    expect(texts()).toEqual(["a"]);
  });
});

describe("retryAll", () => {
  it("resends failed messages oldest first and stops at the first new failure", async () => {
    let fail = true;
    let next = 2n;
    const sent: string[] = [];
    const ws = {
      onPush: () => {},
      request: (p: Payload) => {
        const content = p.case === "sendMessage" ? p.value.content : new Uint8Array();
        const text = new TextDecoder().decode(content);
        sent.push(text);
        if (fail || text === "y") return Promise.reject(new Error("rate limited"));
        const seq = next++;
        return Promise.resolve<Payload>({
          case: "messageAck",
          value: create(MessageAckSchema, {
            message: create(MessageSchema, {
              id: seq * 10n,
              seq,
              conversationId: 7n,
              content,
            }),
          }),
        });
      },
    } as unknown as WsClient;
    useChat.setState({
      selected: 7n,
      replyingTo: null,
      messages: { "7": [msg(1n, "a")] },
      lastSeq: { "7": 1n },
    });
    for (const t of ["x", "y", "z"]) await useChat.getState().send(ws, 1n, t);
    fail = false;
    sent.length = 0;

    await useChat.getState().retryAll(ws);

    expect(sent).toEqual(["x", "y"]);
    const list = useChat.getState().messages["7"] ?? [];
    expect(list.map((m) => [m.text, m.failed === true])).toEqual([
      ["a", false],
      ["z", true],
      ["x", false],
      ["y", true],
    ]);
  });
});
