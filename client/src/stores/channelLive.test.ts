import { create } from "@bufbuild/protobuf";
import { expect, it } from "vitest";

import type { ChannelEvent } from "../api/channel-messages";
import {
  type ChannelMessage,
  ChannelMessageDeletedSchema,
  ChannelMessageSchema,
  ChannelMessageUpdatedSchema,
  ChannelReactionUpdatedSchema,
} from "../gen/v1/messages_pb";
import { applyChannelEvent, channelMessages, emptyLive } from "./channelLive";

const ME = 1n;
const msg = (id: bigint, text: string, reactions: ChannelMessage["reactions"] = []) =>
  create(ChannelMessageSchema, { id, channelId: 9n, authorId: 2n, text, reactions });
const chip = (count: number, me: boolean) => ({ emoji: "👍", count, me });
const page = (...messages: ChannelMessage[]) => [{ messages }];

const created = (m: ChannelMessage): ChannelEvent => ({ case: "channelMessage", value: m });
const edited = (id: bigint, text: string): ChannelEvent => ({
  case: "channelMessageUpdated",
  value: create(ChannelMessageUpdatedSchema, { message: { ...msg(id, text), editedAt: 5n } }),
});
const deleted = (messageId: bigint): ChannelEvent => ({
  case: "channelMessageDeleted",
  value: create(ChannelMessageDeletedSchema, { channelId: 9n, messageId }),
});
const reacted = (userId: bigint, count: number, added = true): ChannelEvent => ({
  case: "channelReactionUpdated",
  value: create(ChannelReactionUpdatedSchema, { messageId: 1n, emoji: "👍", userId, count, added }),
});
const after = (...events: ChannelEvent[]) =>
  events.reduce((live, event) => applyChannelEvent(live, event, ME), emptyLive);

it("keeps live edits and deletes over a page read before them", () => {
  const live = after(created(msg(3n, "new")), edited(1n, "fixed"), deleted(2n), edited(7n, "old"));
  const list = channelMessages(page(msg(2n, "gone"), msg(1n, "typo")), live);
  expect(list.map((m) => [m.id, m.text, m.editedAt])).toEqual([
    [1n, "fixed", 5n],
    [3n, "new", undefined],
  ]);
});

it("does not bring back a message whose create arrives after its delete", () => {
  expect(channelMessages([], after(deleted(1n), created(msg(1n, "late"))))).toEqual([]);
});

it("keeps my own reaction when someone else changes the count", () => {
  const pages = page(create(ChannelMessageSchema, { id: 1n, reactions: [chip(1, true)] }));
  const chips = (...events: ChannelEvent[]) =>
    channelMessages(pages, after(...events))[0]?.reactions;
  expect(chips(reacted(2n, 2))).toEqual([chip(2, true)]);
  expect(chips(reacted(ME, 1, false), reacted(3n, 2))).toEqual([chip(2, false)]);
  expect(chips(reacted(ME, 0, false))).toEqual([]);
});
