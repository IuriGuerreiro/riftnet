import { create } from "@bufbuild/protobuf";
import { describe, expect, it, vi } from "vitest";

import { createEnvelope, type RequestArgs, type WsClient } from "../api/ws";
import { ConversationSchema, ConversationUpdatedSchema } from "../gen/v1/conversations_pb";
import type { Envelope } from "../gen/v1/envelope_pb";
import {
  HistorySchema,
  MessageAckSchema,
  MessageSchema,
  SyncResultSchema,
} from "../gen/v1/messages_pb";
import { type ChatMessage, replyTarget, useChat } from "./chat";

vi.mock("../platform", () => ({ platform: { wsUrl: "ws://localhost" } }));

type Payload = Envelope["payload"];

const msg = (id: bigint, text = "hi"): ChatMessage => ({ id, seq: id, authorId: 1n, text });

function fakeWs(answer: (p: Payload) => Payload) {
  const sent: Payload[] = [];
  const ws = {
    onPush: () => {},
    request: (...args: RequestArgs) => {
      const p = createEnvelope(0n, ...args).payload;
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

describe("older messages", () => {
  const page = (from: bigint, count: number) =>
    Array.from({ length: count }, (_, i) =>
      create(MessageSchema, { id: from - BigInt(i), seq: from - BigInt(i), conversationId: 7n }),
    );
  const paged = () =>
    fakeWs((p) => {
      const before = p.case === "getHistory" ? p.value.beforeId : 0n;
      const messages = before ? page(before - 1n, Number(before) - 1) : page(75n, 50);
      return { case: "history", value: create(HistorySchema, { messages }) };
    });
  const empty = {
    conversations: [create(ConversationSchema, { id: 7n })],
    messages: {},
    lastSeq: {},
    startReached: {},
    deleted: {},
  };

  it("loads the rest of a long chat, then knows it is at the start", async () => {
    const { ws, sent } = paged();
    useChat.setState(empty);

    await useChat.getState().select(ws, 7n);
    expect(useChat.getState().startReached["7"]).toBe(false);

    await Promise.all([useChat.getState().loadOlder(ws, 7n), useChat.getState().loadOlder(ws, 7n)]);
    const loaded = useChat.getState().messages["7"]?.map((m) => m.id);
    expect(loaded).toEqual(Array.from({ length: 75 }, (_, i) => BigInt(i + 1)));
    expect(useChat.getState().startReached["7"]).toBe(true);

    await useChat.getState().loadOlder(ws, 7n);
    expect(sent.filter((p) => p.case === "getHistory")).toHaveLength(2);
  });

  it("loads history when a message arrived before the chat was opened", async () => {
    const { ws } = paged();
    useChat.setState({ ...empty, messages: { "7": [msg(76n)] }, lastSeq: { "7": 76n } });

    await useChat.getState().select(ws, 7n);

    expect(useChat.getState().messages["7"]).toHaveLength(51);
  });

  it("can page again after a sync skipped messages", async () => {
    const { ws } = fakeWs(() => ({
      case: "syncResult",
      value: create(SyncResultSchema, { complete: false, messages: page(900n, 5) }),
    }));
    useChat.setState({ ...empty, lastSeq: { "7": 1n }, startReached: { "7": true } });

    await useChat.getState().select(ws, 7n);

    expect(useChat.getState().startReached["7"]).toBe(false);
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
      request: (...args: RequestArgs) => {
        const p = createEnvelope(0n, ...args).payload;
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
      request: (...args: RequestArgs) => {
        const p = createEnvelope(0n, ...args).payload;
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

describe("conversation history", () => {
  it("uses history once and resumes from the latest sync cursor, even after an empty update", async () => {
    const { ws, sent } = fakeWs((p) =>
      p.case === "getHistory"
        ? { case: "history", value: create(HistorySchema) }
        : { case: "syncResult", value: create(SyncResultSchema, { complete: true, lastSeq: 7n }) },
    );
    useChat.setState({
      conversations: [create(ConversationSchema, { id: 7n })],
      messages: {},
      lastSeq: {},
      startReached: {},
    });

    for (let i = 0; i < 3; i++) await useChat.getState().select(ws, 7n);
    expect(sent.filter((p) => p.case !== "markRead")).toMatchObject([
      { case: "getHistory", value: { limit: 50, beforeId: 0n } },
      { case: "sync", value: { afterSeq: 0n } },
      { case: "sync", value: { afterSeq: 7n } },
    ]);
  });

  it("replaces incomplete history and applies edits and deletes without rolling back a newer cursor", async () => {
    const { ws } = fakeWs(() => ({
      case: "syncResult",
      value: create(SyncResultSchema, {
        messages: [
          { id: 2n, seq: 2n },
          { id: 3n, seq: 3n },
        ],
        edited: [{ id: 2n, seq: 2n, content: new TextEncoder().encode("edited") }],
        deletedIds: [3n],
        lastSeq: 5n,
      }),
    }));
    useChat.setState({
      conversations: [create(ConversationSchema, { id: 7n })],
      messages: { "7": [msg(1n)] },
      lastSeq: { "7": 9n },
      deleted: {},
    });

    await useChat.getState().select(ws, 7n);
    expect(useChat.getState().messages["7"]).toMatchObject([{ id: 2n, text: "edited" }]);
    expect(useChat.getState().deleted["7"]).toEqual([3n]);
    expect(useChat.getState().lastSeq["7"]).toBe(9n);
  });
});

it("keeps a message and shows the request error until deletion succeeds", async () => {
  const { ws } = fakeWs(() => {
    throw new Error("offline");
  });
  const { ws: online } = fakeWs(() => createEnvelope(1n, "deleteMessageAck", { seq: 2n }).payload);
  useChat.setState({ selected: 7n, messages: { "7": [msg(1n)] }, lastSeq: { "7": 1n } });
  expect(await useChat.getState().remove(ws, 1n)).toBe(false);
  expect(useChat.getState().error).toBe("offline");
  expect(useChat.getState().messages["7"]).toHaveLength(1);
  expect(await useChat.getState().remove(online, 1n)).toBe(true);
  expect(useChat.getState().error).toBeNull();
  expect(useChat.getState().messages["7"]).toEqual([]);
});

it("preserves private read state without mutating group updates and closes removed chats", async () => {
  const { ws } = fakeWs(() => ({ case: undefined }));
  const previous = create(ConversationSchema, { id: 7n, unreadCount: 2, lastReadSeq: 5n });
  useChat.setState({ selected: 7n, conversations: [previous], lastSeq: {} });
  await useChat.getState().attach(ws, 1n);
  const updated = create(ConversationUpdatedSchema, {
    conversation: { id: 7n, name: "Renamed", members: [{ id: 1n }] },
  });
  ws.onPush({ case: "conversationUpdated", value: updated });
  expect(useChat.getState().conversations).toMatchObject([
    { name: "Renamed", unreadCount: 2, lastReadSeq: 5n },
  ]);
  expect(updated.conversation?.unreadCount).toBe(0);
  ws.onPush({
    case: "conversationUpdated",
    value: create(ConversationUpdatedSchema, { conversation: { id: 7n, members: [] } }),
  });
  expect(useChat.getState().conversations).toEqual([]);
  expect(useChat.getState().selected).toBeNull();
});
