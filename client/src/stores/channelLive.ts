import type { ChannelEvent } from "../api/channel-messages";
import type { ChannelMessage } from "../gen/v1/messages_pb";
import type { ChatMessage } from "./chat";
import { fromProto, type ReactionChip } from "./reactions";

// INVARIANT: holds every change since this connection opened, so a history page read before a change can't undo it.
export interface ChannelLive {
  created: ReadonlyMap<bigint, ChannelMessage>;
  edited: ReadonlyMap<bigint, ChannelMessage>;
  deleted: ReadonlySet<bigint>;
  reactions: ReadonlyMap<bigint, ReadonlyMap<string, { count: number; me?: boolean }>>;
}

export const emptyLive: ChannelLive = {
  created: new Map(),
  edited: new Map(),
  deleted: new Set(),
  reactions: new Map(),
};

export function applyChannelEvent(live: ChannelLive, event: ChannelEvent, myId: bigint) {
  switch (event.case) {
    case "channelMessage":
      return { ...live, created: new Map(live.created).set(event.value.id, event.value) };
    case "channelMessageUpdated": {
      const { message } = event.value;
      if (!message) return live;
      return { ...live, edited: new Map(live.edited).set(message.id, message) };
    }
    case "channelMessageDeleted":
      return { ...live, deleted: new Set(live.deleted).add(event.value.messageId) };
    case "channelReactionUpdated": {
      const { messageId, emoji, count, userId, added } = event.value;
      const chips = new Map(live.reactions.get(messageId));
      const me = userId === myId ? added : chips.get(emoji)?.me;
      chips.set(emoji, { count, me });
      return { ...live, reactions: new Map(live.reactions).set(messageId, chips) };
    }
  }
}

export function channelMessages(
  pages: { messages: ChannelMessage[] }[],
  live: ChannelLive,
): ChatMessage[] {
  const all = new Map(live.created);
  for (const page of pages) for (const m of page.messages) all.set(m.id, m);
  return [...all.values()]
    .filter((m) => !live.deleted.has(m.id))
    .sort((a, b) => (a.id < b.id ? -1 : 1))
    .map((m) => {
      const { text, editedAt } = live.edited.get(m.id) ?? m;
      return {
        id: m.id,
        seq: m.id,
        authorId: m.authorId,
        text,
        editedAt: editedAt || undefined,
        attachments: m.attachments.length ? m.attachments : undefined,
        replyTo: m.replyTo || undefined,
        reactions: withLive(fromProto(m.reactions), live.reactions.get(m.id)),
      };
    });
}

function withLive(
  chips: ReactionChip[],
  live: ReadonlyMap<string, { count: number; me?: boolean }> = new Map(),
) {
  const merged = new Map(chips.map((chip) => [chip.emoji, chip]));
  for (const [emoji, { count, me }] of live) {
    if (count === 0) merged.delete(emoji);
    else merged.set(emoji, { emoji, count, me: me ?? merged.get(emoji)?.me ?? false });
  }
  return [...merged.values()];
}
