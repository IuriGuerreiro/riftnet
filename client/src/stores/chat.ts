import { create } from "zustand";
import { combine } from "zustand/middleware";

import type { RequestArgs, WsClient } from "../api/ws";
import { type Conversation, ConversationKind } from "../gen/v1/conversations_pb";
import type { Envelope } from "../gen/v1/envelope_pb";
import type { Attachment, Message, SyncResult } from "../gen/v1/messages_pb";
import { applyReaction, fromProto as reactionsFromProto, type ReactionChip } from "./reactions";
import { withRequestError } from "./request";

type Key = string;

export interface ChatMessage {
  id: bigint;
  nonce?: string;
  seq: bigint;
  authorId: bigint;
  text: string;
  editedAt?: bigint;
  attachments?: Attachment[];
  replyTo?: bigint;
  reactions?: ReactionChip[];
  pending?: boolean;
  failed?: boolean;
  after?: bigint;
  order?: number;
  attachmentIds?: bigint[];
}

interface ChatState {
  conversations: Conversation[];
  messages: Record<Key, ChatMessage[]>;
  lastSeq: Record<Key, bigint>;
  startReached: Record<Key, boolean>;
  selected: bigint | null;
  replyingTo: bigint | null;
  deleted: Record<Key, bigint[]>;
  error: string | null;
}

const enc = new TextEncoder();
const dec = new TextDecoder();
const key = (id: bigint): Key => id.toString();
// WARN: only History/Sync carry reactions. Pushes must leave the key out, or addMessages wipes ours.
const toChat = (m: Message, withReactions = false): ChatMessage => ({
  id: m.id,
  seq: m.seq,
  authorId: m.authorId,
  text: dec.decode(m.content),
  editedAt: m.editedAt || undefined,
  attachments: m.attachments.length ? m.attachments : undefined,
  replyTo: m.replyTo || undefined,
  ...(withReactions ? { reactions: reactionsFromProto(m.reactions) } : {}),
});

export type ReplyTarget =
  { state: "loaded"; message: ChatMessage } | { state: "deleted" } | { state: "missing" };

export function replyTarget(
  messages: ChatMessage[],
  deleted: bigint[] | undefined,
  id: bigint,
): ReplyTarget {
  const message = messages.find((m) => m.id === id);
  if (message) return { state: "loaded", message };
  if (deleted?.includes(id)) return { state: "deleted" };
  return { state: "missing" };
}

const MAX_JUMP_PAGES = 20;

// INVARIANT: failed sends sit after the newest message seen when sent; in-flight ones stay last.
function timelineKey(m: ChatMessage): [bigint | null, number, number] {
  if (m.id !== 0n) return [m.seq, 0, 0];
  return [m.failed ? (m.after ?? 0n) : null, 1, m.order ?? 0];
}

export function byTimeline(a: ChatMessage, b: ChatMessage): number {
  const [pa, ra, oa] = timelineKey(a);
  const [pb, rb, ob] = timelineKey(b);
  if (pa !== pb) {
    if (pa === null) return 1;
    if (pb === null) return -1;
    return pa < pb ? -1 : 1;
  }
  return ra - rb || oa - ob;
}

export const isGroup = (c: Conversation) => c.kind === ConversationKind.GROUP;

const initialChat: ChatState = {
  conversations: [],
  messages: {},
  lastSeq: {},
  startReached: {},
  selected: null,
  replyingTo: null,
  deleted: {},
  error: null,
};

const chat = combine(initialChat, (set, get) => {
  const run = withRequestError(set);
  let myId = 0n;
  let sendCounter = 0;
  const loadingOlder = new Set<Key>();

  function addMessages(conversationId: bigint, incoming: ChatMessage[], update?: SyncResult) {
    const k = key(conversationId);
    let list = update && !update.complete ? [] : (get().messages[k] ?? []);
    let seen = get().lastSeq[k] ?? 0n;
    if (update && update.lastSeq > seen) seen = update.lastSeq;
    for (const m of incoming) {
      if (!m.pending && m.seq > seen) seen = m.seq;
      const same = (x: ChatMessage) =>
        (m.id !== 0n && x.id === m.id) || (!!m.nonce && x.nonce === m.nonce);
      const merged = Object.assign({}, ...list.filter(same), m, {
        pending: m.pending,
        failed: m.failed,
      }) as ChatMessage;
      list = [...list.filter((x) => !same(x)), merged];
    }
    if (incoming.length) list.sort(byTimeline);
    set((s) => ({ messages: { ...s.messages, [k]: list }, lastSeq: { ...s.lastSeq, [k]: seen } }));
  }

  async function deliver(ws: WsClient, conversationId: bigint, draft: ChatMessage) {
    const order = ++sendCounter;
    const after = get().lastSeq[key(conversationId)] ?? 0n;
    const local = { ...draft, order, after, pending: true, failed: false };
    const { nonce, text, replyTo, attachmentIds = [] } = local;
    addMessages(conversationId, [local]);
    try {
      const reply = await ws.request("sendMessage", {
        conversationId,
        content: enc.encode(text),
        nonce,
        attachmentIds,
        replyTo: replyTo ?? 0n,
      });
      if (reply.case === "messageAck" && reply.value.message) {
        addMessages(conversationId, [
          { ...toChat(reply.value.message), nonce, pending: false, failed: false },
        ]);
      }
    } catch (e) {
      const sentBefore = (get().messages[key(conversationId)] ?? [])
        .filter((m) => m.id !== 0n && m.order !== undefined && m.order < order)
        .reduce((max, m) => (m.seq > max ? m.seq : max), after);
      addMessages(conversationId, [{ ...local, id: 0n, seq: 0n, after: sentBefore, failed: true }]);
      set({ error: (e as Error).message });
    }
  }

  function setReactions(
    conversationId: bigint,
    messageId: bigint,
    f: (r?: ReactionChip[]) => ReactionChip[],
  ) {
    const k = key(conversationId);
    set((s) => ({
      messages: {
        ...s.messages,
        [k]: (s.messages[k] ?? []).map((m) =>
          m.id === messageId ? { ...m, reactions: f(m.reactions) } : m,
        ),
      },
    }));
  }

  function removeMessages(conversationId: bigint, ids: bigint[]) {
    const k = key(conversationId);
    set((s) => ({
      messages: { ...s.messages, [k]: (s.messages[k] ?? []).filter((m) => !ids.includes(m.id)) },
      deleted: { ...s.deleted, [k]: [...(s.deleted[k] ?? []), ...ids] },
      replyingTo: s.replyingTo !== null && ids.includes(s.replyingTo) ? null : s.replyingTo,
    }));
  }

  function noteSeq(ws: WsClient, conversationId: bigint, seq: bigint) {
    const k = key(conversationId);
    const last = get().lastSeq[k];
    if (last === undefined) return;
    if (seq > last + 1n) void sync(ws, conversationId);
    else if (seq > last) set((s) => ({ lastSeq: { ...s.lastSeq, [k]: seq } }));
  }

  async function sync(ws: WsClient, conversationId: bigint) {
    const after = get().lastSeq[key(conversationId)] ?? 0n;
    const reply = await ws.request("sync", { conversationId, afterSeq: after });
    if (reply.case !== "syncResult") return;
    const r = reply.value;
    if (!r.complete) setStartReached(conversationId, false);
    addMessages(
      conversationId,
      [...r.messages, ...r.edited].map((m) => toChat(m, true)),
      r,
    );
    removeMessages(conversationId, r.deletedIds);
  }

  function setStartReached(conversationId: bigint, reached: boolean) {
    set((s) => ({ startReached: { ...s.startReached, [key(conversationId)]: reached } }));
  }

  async function loadHistory(ws: WsClient, conversationId: bigint, beforeId?: bigint) {
    const limit = beforeId === undefined ? 50 : 100;
    const reply = await ws.request("getHistory", { conversationId, beforeId, limit });
    if (reply.case !== "history") return false;
    const page = reply.value.messages;
    if (page.length || beforeId === undefined)
      addMessages(
        conversationId,
        page.map((m) => toChat(m, true)),
      );
    setStartReached(conversationId, page.length < limit);
    return page.length > 0;
  }

  function oldestLoaded(conversationId: bigint) {
    const loaded = (get().messages[key(conversationId)] ?? []).filter((m) => m.id !== 0n);
    return loaded.reduce((min, m) => (m.id < min ? m.id : min), loaded[0]?.id ?? 0n);
  }

  async function loadConversations(ws: WsClient) {
    const reply = await ws.request("listConversations", {});
    if (reply.case === "conversations") set({ conversations: reply.value.conversations });
  }

  function moveToFront(c: Conversation) {
    set({ conversations: [c, ...get().conversations.filter((x) => x.id !== c.id)] });
  }

  function upsertConversation(c: Conversation) {
    const { conversations, selected } = get();
    if (!c.members.some((m) => m.id === myId)) {
      set({
        conversations: conversations.filter((x) => x.id !== c.id),
        selected: selected === c.id ? null : selected,
      });
      return;
    }
    const previous = conversations.find((x) => x.id === c.id);
    moveToFront(
      previous ? { ...c, unreadCount: previous.unreadCount, lastReadSeq: previous.lastReadSeq } : c,
    );
  }

  function patchConversation(id: bigint, patch: Partial<Conversation>) {
    set((s) => ({
      conversations: s.conversations.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    }));
  }

  async function markRead(ws: WsClient, conversationId: bigint, seq: bigint) {
    patchConversation(conversationId, { unreadCount: 0 });
    await ws.request("markRead", { conversationId, seq }).catch(() => null);
  }

  function groupRequest(ws: WsClient, ...args: RequestArgs) {
    return run(async () => {
      const reply = await ws.request(...args);
      if (reply.case === "conversation" && reply.value.conversation)
        upsertConversation(reply.value.conversation);
      return reply;
    });
  }

  async function changeMessage(change: (conversationId: bigint) => Promise<void>) {
    const id = get().selected;
    if (!id) return false;
    const saved = await run(async () => {
      await change(id);
      return true;
    });
    return saved ?? false;
  }

  function readUpToLatest(ws: WsClient, conversationId: bigint) {
    const c = get().conversations.find((x) => x.id === conversationId);
    const local = get().lastSeq[key(conversationId)] ?? 0n;
    const seq = c && c.lastSeq > local ? c.lastSeq : local;
    if (seq > 0n) return markRead(ws, conversationId, seq);
  }

  function onPush(payload: Envelope["payload"], ws: WsClient) {
    if (payload.case === "conversationUpdated" && payload.value.conversation) {
      upsertConversation(payload.value.conversation);
      return;
    }
    if (payload.case === "readStateUpdated") {
      const { conversationId, lastReadSeq, unreadCount } = payload.value;
      patchConversation(conversationId, { lastReadSeq, unreadCount });
      return;
    }
    if (payload.case === "messageUpdated" && payload.value.message) {
      const m = payload.value.message;
      if (get().messages[key(m.conversationId)]?.some((x) => x.id === m.id))
        addMessages(m.conversationId, [toChat(m)]);
      noteSeq(ws, m.conversationId, payload.value.seq);
      return;
    }
    if (payload.case === "reactionUpdated") {
      const ev = payload.value;
      setReactions(ev.conversationId, ev.messageId, (r) => applyReaction(r, ev, myId));
      noteSeq(ws, ev.conversationId, ev.seq);
      return;
    }
    if (payload.case === "messageDeleted") {
      const { conversationId, messageId, seq } = payload.value;
      removeMessages(conversationId, [messageId]);
      noteSeq(ws, conversationId, seq);
      return;
    }
    if (payload.case !== "messageCreated" || !payload.value.message) return;
    const m = payload.value.message;
    const k = key(m.conversationId);
    const last = get().lastSeq[k];
    if (last !== undefined && m.seq > last + 1n) void sync(ws, m.conversationId);
    addMessages(m.conversationId, [toChat(m)]);
    const c = get().conversations.find((x) => x.id === m.conversationId);
    if (!c) {
      void loadConversations(ws);
      return;
    }
    const mine = m.authorId === myId;
    const open = get().selected === m.conversationId;
    moveToFront({
      ...c,
      lastSeq: m.seq > c.lastSeq ? m.seq : c.lastSeq,
      unreadCount: mine || open ? c.unreadCount : Math.min(c.unreadCount + 1, 10),
    });
    if (open && !mine) void markRead(ws, m.conversationId, m.seq);
  }

  async function select(ws: WsClient, conversationId: bigint) {
    if (!get().conversations.some((c) => c.id === conversationId)) await loadConversations(ws);
    set({ selected: conversationId, replyingTo: null });
    if (get().startReached[key(conversationId)] === undefined)
      await loadHistory(ws, conversationId);
    else await sync(ws, conversationId);
    await readUpToLatest(ws, conversationId);
  }

  async function retry(ws: WsClient, nonce: string) {
    const conversationId = get().selected;
    if (!conversationId) return;
    const m = get().messages[key(conversationId)]?.find((x) => x.nonce === nonce);
    if (!m?.failed) return;
    await deliver(ws, conversationId, m);
  }

  return {
    select,
    retry,
    setReplyingTo: (messageId: bigint | null) => set({ replyingTo: messageId }),

    loadOlder: async (ws: WsClient, conversationId: bigint) => {
      const k = key(conversationId);
      const oldest = oldestLoaded(conversationId);
      if (loadingOlder.has(k) || get().startReached[k] !== false) return;
      loadingOlder.add(k);
      await run(() => loadHistory(ws, conversationId, oldest || undefined));
      loadingOlder.delete(k);
    },

    loadUntil: async (ws: WsClient, conversationId: bigint, messageId: bigint) => {
      const k = key(conversationId);
      const has = () => get().messages[k]?.some((m) => m.id === messageId) ?? false;
      for (let page = 0; page < MAX_JUMP_PAGES && !has(); page++) {
        const oldest = oldestLoaded(conversationId);
        if (oldest !== 0n && oldest < messageId) break;
        if (!(await loadHistory(ws, conversationId, oldest))) break;
      }
      return has();
    },

    attach: async (ws: WsClient, me: bigint) => {
      myId = me;
      ws.onPush = (p) => onPush(p, ws);
      try {
        await loadConversations(ws);
        for (const k of Object.keys(get().lastSeq)) await sync(ws, BigInt(k));
      } catch (e) {
        set({ error: (e as Error).message });
      }
    },

    openDm: async (ws: WsClient, username: string) => {
      try {
        const reply = await ws.request("openDm", { username });
        if (reply.case !== "conversation" || !reply.value.conversation) return;
        await loadConversations(ws);
        await select(ws, reply.value.conversation.id);
        set({ error: null });
      } catch (e) {
        set({ error: (e as Error).message });
      }
    },

    createGroup: async (ws: WsClient, name: string, usernames: string[]) => {
      const reply = await groupRequest(ws, "createGroup", {
        name,
        usernames,
        nonce: crypto.randomUUID(),
      });
      if (reply?.case === "conversation" && reply.value.conversation)
        await select(ws, reply.value.conversation.id);
    },

    addMember: async (ws: WsClient, username: string) => {
      const conversationId = get().selected;
      if (conversationId) await groupRequest(ws, "addMember", { conversationId, username });
    },

    renameGroup: async (ws: WsClient, name: string) => {
      const conversationId = get().selected;
      if (conversationId) await groupRequest(ws, "renameGroup", { conversationId, name });
    },

    leaveGroup: async (ws: WsClient) => {
      const conversationId = get().selected;
      if (!conversationId) return;
      const reply = await groupRequest(ws, "leaveGroup", { conversationId });
      if (reply)
        set((s) => ({
          conversations: s.conversations.filter((c) => c.id !== conversationId),
          selected: null,
        }));
    },

    send: async (
      ws: WsClient,
      myId: bigint,
      text: string,
      attachmentIds: bigint[] = [],
      to?: bigint,
      reply?: bigint,
    ) => {
      const conversationId = to ?? get().selected;
      if (!conversationId || (!text.trim() && !attachmentIds.length)) return;
      const wanted = to === undefined ? (get().replyingTo ?? undefined) : reply;
      if (wanted !== undefined && get().replyingTo === wanted) set({ replyingTo: null });
      const originalDeleted =
        wanted !== undefined && get().deleted[key(conversationId)]?.includes(wanted) === true;
      const replyTo = originalDeleted ? undefined : wanted;
      await deliver(ws, conversationId, {
        id: 0n,
        nonce: crypto.randomUUID(),
        seq: 0n,
        authorId: myId,
        text,
        replyTo,
        attachmentIds,
      });
    },

    retryAll: async (ws: WsClient) => {
      const conversationId = get().selected;
      if (!conversationId) return;
      const failed = (get().messages[key(conversationId)] ?? []).filter((m) => m.failed);
      for (const m of failed) {
        if (!m.nonce) continue;
        await retry(ws, m.nonce);
        const now = get().messages[key(conversationId)]?.find((x) => x.nonce === m.nonce);
        if (now?.failed) return;
      }
    },

    dismiss: (nonce: string) => {
      const conversationId = get().selected;
      if (!conversationId) return;
      const k = key(conversationId);
      set((s) => ({
        messages: {
          ...s.messages,
          [k]: (s.messages[k] ?? []).filter((m) => !(m.failed && m.nonce === nonce)),
        },
      }));
    },

    edit: async (ws: WsClient, messageId: bigint, text: string) => {
      if (!text.trim()) return false;
      return changeMessage(async (conversationId) => {
        const reply = await ws.request("editMessage", {
          conversationId,
          messageId,
          content: enc.encode(text),
        });
        if (reply.case === "editMessageAck" && reply.value.message) {
          addMessages(conversationId, [toChat(reply.value.message)]);
          noteSeq(ws, conversationId, reply.value.seq);
        }
      });
    },

    remove: (ws: WsClient, messageId: bigint) =>
      changeMessage(async (conversationId) => {
        const reply = await ws.request("deleteMessage", { conversationId, messageId });
        removeMessages(conversationId, [messageId]);
        if (reply.case === "deleteMessageAck" && reply.value.seq)
          noteSeq(ws, conversationId, reply.value.seq);
      }),

    toggleReaction: async (ws: WsClient, messageId: bigint, emoji: string) => {
      await changeMessage(async (conversationId) => {
        const message = get().messages[key(conversationId)]?.find((m) => m.id === messageId);
        const mine = message?.reactions?.some((r) => r.emoji === emoji && r.me);
        const value = { conversationId, messageId, emoji };
        const reply = await (mine
          ? ws.request("removeReaction", value)
          : ws.request("addReaction", value));
        if (reply.case === "reactionAck") {
          const chips = reactionsFromProto(reply.value.reactions);
          setReactions(conversationId, messageId, () => chips);
          if (reply.value.seq) noteSeq(ws, conversationId, reply.value.seq);
        }
      });
    },

    reactors: async (ws: WsClient, messageId: bigint, emoji: string) => {
      const conversationId = get().selected;
      if (!conversationId) return [];
      const reply = await ws.request("getReactors", { conversationId, messageId, emoji });
      return reply.case === "reactors" ? reply.value.userIds : [];
    },
  };
});

export const useChat = create(chat);
