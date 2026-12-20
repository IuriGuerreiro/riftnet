import { useNameFor } from "@/features/session/useRealtime";
import { otherMember } from "@/features/sidebar/conversation";
import { CallState, myId, peerConnection, useCalls } from "@/stores/calls";
import { isGroup, useChat } from "@/stores/chat";
import { useConnection } from "@/stores/connection";

export function useCallInfo() {
  const { current, joined, sharing, speaking, muted, deafened, leave } = useCalls();
  const me = useConnection((s) => s.user);
  const ws = useConnection((s) => s.ws);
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
  const state = peerConnection()?.connectionState;
  const disconnected = state === "disconnected" || state === "failed";
  const ringing = current.state === CallState.RINGING;
  const self = myId();
  const someoneElseSharing = current.sharingUserIds.some((id) => id !== self);
  const watching = current.watch !== undefined;
  const shareBlocked = sharing
    ? undefined
    : someoneElseSharing
      ? "Someone else is sharing"
      : watching
        ? "Stop watching together to share your screen"
        : undefined;
  return {
    call: current,
    title,
    group: conversation ? isGroup(conversation) : false,
    ringing,
    disconnected,
    connecting: !ringing && !joined && !disconnected,
    joined,
    watching,
    shareBlocked,
    canShare: !!ws && (sharing || (joined && shareBlocked === undefined)),
    canWatch: !!ws && joined && current.sharingUserIds.length === 0,
    isSpeaking: (id: bigint) =>
      !ringing && speaking.includes(id) && !(id === self && (muted || deafened)),
    hangUp: () => ws && void leave(ws),
  };
}
