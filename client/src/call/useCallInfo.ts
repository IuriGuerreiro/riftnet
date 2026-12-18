import { useNameFor } from "@/features/session/useRealtime";
import { otherMember } from "@/features/sidebar/conversation";
import { CallState, peerConnection, useCalls } from "@/stores/calls";
import { isGroup, useChat } from "@/stores/chat";
import { useConnection } from "@/stores/connection";

export function useCallInfo() {
  const current = useCalls((s) => s.current);
  const joined = useCalls((s) => s.joined);
  const me = useConnection((s) => s.user);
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
  return {
    call: current,
    title,
    group: conversation ? isGroup(conversation) : false,
    ringing,
    disconnected,
    connecting: !ringing && !joined && !disconnected,
    joined,
  };
}
