import type { Envelope } from "../gen/v1/envelope_pb";
import { type RequestArgs, type WsClient, WsError } from "./ws";

type Payload = Envelope["payload"];
const EVENTS = [
  "channelMessage",
  "channelMessageUpdated",
  "channelMessageDeleted",
  "channelReactionUpdated",
] as const;
export type ChannelEvent = Extract<Payload, { case: (typeof EVENTS)[number] }>;

const isEvent = (payload: Payload): payload is ChannelEvent =>
  (EVENTS as readonly (string | undefined)[]).includes(payload.case);

export async function channelHistory(ws: WsClient, channelId: bigint, beforeId: bigint) {
  const reply = await ws.request("getChannelHistory", { channelId, beforeId });
  if (reply.case !== "channelHistory") throw new WsError("bad_reply", "Expected channel history");
  return reply.value;
}

// INVARIANT: the reply to a change is the same event everyone else gets as a push.
export async function changeChannel(ws: WsClient, ...args: RequestArgs): Promise<ChannelEvent> {
  const reply = await ws.request(...args);
  if (!isEvent(reply)) throw new WsError("bad_reply", "Unexpected server response");
  return reply;
}

export async function channelReactors(
  ws: WsClient,
  channelId: bigint,
  messageId: bigint,
  emoji: string,
) {
  const reply = await ws.request("getChannelReactors", { channelId, messageId, emoji });
  return reply.case === "reactors" ? reply.value.userIds : [];
}

function channelOf(event: ChannelEvent) {
  return event.case === "channelMessageUpdated"
    ? event.value.message?.channelId
    : event.value.channelId;
}

export function onChannelEvent(
  ws: WsClient,
  channelId: bigint,
  receive: (event: ChannelEvent) => void,
) {
  return ws.addPushListener((payload) => {
    if (isEvent(payload) && channelOf(payload) === channelId) receive(payload);
  });
}
