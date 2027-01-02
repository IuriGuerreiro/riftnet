import { Composer } from "@/features/composer/Composer";
import { useAttachmentUpload } from "@/features/composer/useAttachmentUpload";
import { useNameFor } from "@/features/session/useRealtime";
import type { Conversation } from "@/gen/v1/conversations_pb";
import { isGroup, useChat } from "@/stores/chat";
import { useConnection } from "@/stores/connection";
import { fromProto, nameOf } from "@/stores/profiles";
import { useIsBlocked, useSafety } from "@/stores/safety";
import { useTyping } from "@/stores/typing";

import { TypingIndicator } from "./TypingIndicator";

export function ChatComposer({
  conversation: c,
  placeholder,
}: {
  conversation: Conversation;
  placeholder: string;
}) {
  const ws = useConnection((s) => s.ws);
  const me = useConnection((s) => s.user);
  const nameFor = useNameFor();
  const uploads = useAttachmentUpload(c.id);
  const replyId = useChat((s) => s.replyingTo);
  const reply = useChat((s) =>
    s.replyingTo === null
      ? undefined
      : s.messages[c.id.toString()]?.find((m) => m.id === s.replyingTo),
  );
  const setReplyingTo = useChat((s) => s.setReplyingTo);
  const members = c.members
    .filter((m) => m.id !== me?.id && m.username)
    .map((m) => ({ id: m.id.toString(), username: m.username, name: nameOf(fromProto(m)) }));
  const other = isGroup(c) ? undefined : c.members.find((m) => m.id !== me?.id);
  const blocked = useIsBlocked(other?.id);
  const unblock = useSafety((s) => s.unblock);

  if (other && blocked) {
    return (
      <div className="mx-4 mb-4 flex items-center justify-between gap-3 rounded-xl border border-border bg-surface-1 px-4 py-3 text-sm">
        <span className="text-muted-foreground">
          You blocked {nameOf(fromProto(other))}. Unblock them to send messages.
        </span>
        <button
          type="button"
          onClick={() => void unblock(other.id.toString())}
          className="h-8 shrink-0 rounded-lg bg-surface-3 px-3 text-xs font-medium hover:bg-surface-4"
        >
          Unblock
        </button>
      </div>
    );
  }

  return (
    <Composer
      draftKey={`chat:${c.id}`}
      placeholder={placeholder}
      disabled={!ws}
      above={<TypingIndicator conversation={c} />}
      members={members}
      replyTo={
        replyId !== null && reply ? { name: nameFor(reply.authorId), text: reply.text } : null
      }
      onCancelReply={() => setReplyingTo(null)}
      uploads={uploads}
      onType={() => ws && useTyping.getState().typed(ws, c.id)}
      onSend={(text, ids) =>
        ws && me && useChat.getState().send(ws, me.id, text, ids, c.id, replyId ?? undefined)
      }
    />
  );
}
