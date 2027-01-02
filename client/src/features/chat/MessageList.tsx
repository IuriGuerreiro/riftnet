import type { ReactNode } from "react";

import { type ChatMessage, useChat } from "../../stores/chat";
import { useConnection } from "../../stores/connection";
import { useSafety } from "../../stores/safety";
import { useNameFor } from "../session/useRealtime";
import type { MessageActions } from "./messageActions";
import { MessageTimeline } from "./MessageTimeline";

const NO_MESSAGES: ChatMessage[] = [];

export function MessageList({
  conversationId,
  myId,
  intro,
}: {
  conversationId: bigint;
  myId?: bigint;
  intro: ReactNode;
}) {
  const k = conversationId.toString();
  const messages = useChat((s) => s.messages[k]) ?? NO_MESSAGES;
  const deleted = useChat((s) => s.deleted[k]);
  const startReached = useChat((s) => s.startReached[k]);
  const ws = useConnection((s) => s.ws);
  const nameFor = useNameFor();
  const chat = useChat.getState();
  const actions: MessageActions = {
    reply: chat.setReplyingTo,
    edit: async (id, text) => !!ws && chat.edit(ws, id, text),
    remove: (id) => ws && chat.remove(ws, id),
    toggleReaction: (id, emoji) => ws && chat.toggleReaction(ws, id, emoji),
    reactors: async (id, emoji) => (ws ? chat.reactors(ws, id, emoji) : []),
    loadUntil: async (id) => (ws ? chat.loadUntil(ws, conversationId, id) : undefined),
    retry: (nonce) => ws && chat.retry(ws, nonce),
    dismiss: chat.dismiss,
    report: (m) =>
      useSafety
        .getState()
        .openReport({ userId: m.authorId.toString(), conversationId, messageId: m.id }),
  };

  return (
    <MessageTimeline
      key={k}
      messages={messages}
      deleted={deleted}
      myId={myId}
      online={!!ws}
      startReached={startReached}
      onLoadOlder={() => ws && void chat.loadOlder(ws, conversationId)}
      intro={intro}
      nameFor={nameFor}
      actions={actions}
    />
  );
}
