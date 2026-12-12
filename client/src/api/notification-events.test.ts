import { create } from "@bufbuild/protobuf";
import { describe, expect, it } from "vitest";

import {
  CallEndedSchema,
  CallIncomingSchema,
  CallSchema,
  CallUpdatedSchema,
} from "../gen/v1/calls_pb";
import { ReadStateUpdatedSchema } from "../gen/v1/conversations_pb";
import { FriendState, FriendUpdatedSchema } from "../gen/v1/friends_pb";
import { Encryption, MessageCreatedSchema, MessageSchema } from "../gen/v1/messages_pb";
import { notificationEvent } from "./notification-events";

const message = (encryption = Encryption.NONE) => ({
  case: "messageCreated" as const,
  value: create(MessageCreatedSchema, {
    message: create(MessageSchema, {
      id: 9n,
      conversationId: 4n,
      authorId: 2n,
      content: new TextEncoder().encode("secret"),
      encryption,
    }),
  }),
});

describe("notification events", () => {
  it("decodes plain messages and never decodes encrypted ones", () => {
    expect(notificationEvent(message(), "1")).toMatchObject({
      kind: "message",
      messageId: 9n,
      authorId: "2",
      text: "secret",
      encrypted: false,
    });
    expect(notificationEvent(message(Encryption.MLS), "1")).toMatchObject({
      text: "",
      encrypted: true,
    });
  });

  it("only treats fully read chats as read", () => {
    const read = (unreadCount: number) => ({
      case: "readStateUpdated" as const,
      value: create(ReadStateUpdatedSchema, { conversationId: 4n, unreadCount }),
    });
    expect(notificationEvent(read(0), "1")).toEqual({ kind: "read", conversationId: 4n });
    expect(notificationEvent(read(2), "1")).toBeNull();
  });

  it("ends a ring once I joined or the call ended", () => {
    const call = create(CallSchema, { id: 7n, conversationId: 4n, callerId: 2n });
    expect(
      notificationEvent({ case: "callIncoming", value: create(CallIncomingSchema, { call }) }, "1"),
    ).toEqual({ kind: "call", callId: 7n, conversationId: 4n, callerId: "2" });
    const updated = (ids: bigint[]) => ({
      case: "callUpdated" as const,
      value: create(CallUpdatedSchema, { call: { ...call, participantIds: ids } }),
    });
    expect(notificationEvent(updated([2n]), "1")).toBeNull();
    expect(notificationEvent(updated([2n, 1n]), "1")).toEqual({ kind: "call-over", callId: 7n });
    expect(
      notificationEvent({ case: "callEnded", value: create(CallEndedSchema, { callId: 7n }) }, "1"),
    ).toEqual({ kind: "call-over", callId: 7n });
  });

  it("maps friend updates to requests and their resolution", () => {
    const update = (state: FriendState) => ({
      case: "friendUpdated" as const,
      value: create(FriendUpdatedSchema, {
        user: { id: 2n, username: "ana", displayName: "" },
        state,
      }),
    });
    expect(notificationEvent(update(FriendState.INCOMING), "1")).toEqual({
      kind: "friend-request",
      userId: "2",
      name: "ana",
    });
    expect(notificationEvent(update(FriendState.FRIEND), "1")).toEqual({
      kind: "friend-request-over",
      userId: "2",
    });
  });
});
