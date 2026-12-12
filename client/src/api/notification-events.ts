import type { Envelope } from "../gen/v1/envelope_pb";
import { FriendState } from "../gen/v1/friends_pb";
import { Encryption } from "../gen/v1/messages_pb";

export type NotificationEvent =
  | {
      kind: "message";
      messageId: bigint;
      conversationId: bigint;
      authorId: string;
      text: string;
      attachments: number;
      encrypted: boolean;
    }
  | { kind: "read"; conversationId: bigint }
  | { kind: "call"; callId: bigint; conversationId: bigint; callerId: string }
  | { kind: "call-over"; callId: bigint }
  | { kind: "friend-request"; userId: string; name: string }
  | { kind: "friend-request-over"; userId: string };

const dec = new TextDecoder();

export function notificationEvent(
  payload: Envelope["payload"],
  myId: string,
): NotificationEvent | null {
  switch (payload.case) {
    case "messageCreated": {
      const m = payload.value.message;
      if (!m) return null;
      const encrypted = m.encryption !== Encryption.NONE;
      return {
        kind: "message",
        messageId: m.id,
        conversationId: m.conversationId,
        authorId: m.authorId.toString(),
        text: encrypted ? "" : dec.decode(m.content),
        attachments: m.attachments.length,
        encrypted,
      };
    }
    case "readStateUpdated":
      return payload.value.unreadCount === 0
        ? { kind: "read", conversationId: payload.value.conversationId }
        : null;
    case "callIncoming": {
      const call = payload.value.call;
      if (!call) return null;
      return {
        kind: "call",
        callId: call.id,
        conversationId: call.conversationId,
        callerId: call.callerId.toString(),
      };
    }
    case "callUpdated": {
      const call = payload.value.call;
      return call?.participantIds.some((id) => id.toString() === myId)
        ? { kind: "call-over", callId: call.id }
        : null;
    }
    case "callEnded":
      return { kind: "call-over", callId: payload.value.callId };
    case "friendUpdated": {
      const user = payload.value.user;
      if (!user) return null;
      const userId = user.id.toString();
      return payload.value.state === FriendState.INCOMING
        ? { kind: "friend-request", userId, name: user.displayName || user.username }
        : { kind: "friend-request-over", userId };
    }
    default:
      return null;
  }
}
