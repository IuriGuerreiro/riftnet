import { useNameFor } from "@/features/session/useRealtime";
import { otherMember } from "@/features/sidebar/conversation";
import { CallState, myId, useCalls } from "@/stores/calls";
import { isGroup, useChat } from "@/stores/chat";
import { useConnection } from "@/stores/connection";
import { useUi } from "@/stores/ui";

export function useCallInfo() {
  const current = useCalls((s) => s.current);
  const joined = useCalls((s) => s.joined);
  const me = useConnection((s) => s.user);
  const ws = useConnection((s) => s.ws);
  const { sharing, speaking, muted, deafened, leave } = useCalls();
  const setStageOpen = useUi((s) => s.setStageOpen);
  const nameFor = useNameFor();
  const conversation = useChat((s) =>
    current ? s.conversations.find((c) => c.id === current.conversationId) : undefined,
  );
  if (!current) return null;
  const title = !conversation
    ? "Call"
    : isGroup(conversation)
      ? conversation.name
      : nameFor(otherMember(conversation, me?.id)?.id);
  const ringing = current.state === CallState.RINGING;
  const self = myId();
  const someoneElseSharing = current.sharingUserIds.some((id) => id !== self);
  return {
    call: current,
    title,
    group: conversation ? isGroup(conversation) : false,
    ringing,
    connecting: !ringing && !joined,
    joined,
    someoneElseSharing,
    canShare: !!ws && joined && (sharing || !someoneElseSharing),
    isSpeaking: (id: bigint) =>
      !ringing && speaking.includes(id) && !(id === self && (muted || deafened)),
    hangUp: () => {
      if (!ws) return;
      void leave(ws);
      setStageOpen(false);
    },
  };
}
