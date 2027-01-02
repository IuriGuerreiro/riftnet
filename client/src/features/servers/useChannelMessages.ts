import { useInfiniteQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";

import {
  changeChannel,
  type ChannelEvent,
  channelHistory,
  channelReactors,
  onChannelEvent,
} from "../../api/channel-messages";
import type { RequestArgs } from "../../api/ws";
import { useAuth } from "../../stores/auth";
import { applyChannelEvent, channelMessages, emptyLive } from "../../stores/channelLive";
import { useConnection } from "../../stores/connection";

const MAX_JUMP_PAGES = 20;

export function useChannelMessages(serverId: string, id: string) {
  const channelId = BigInt(id);
  const userId = useAuth((state) => state.user?.id);
  const myId = userId === undefined ? undefined : BigInt(userId);
  const ws = useConnection((state) => state.ws);
  const [current, setCurrent] = useState({ connection: ws, live: emptyLive });
  const live = current.connection === ws ? current.live : emptyLive;
  const [error, setError] = useState<Error | null>(null);
  const receive = useCallback(
    (event: ChannelEvent) =>
      setCurrent((before) => ({
        connection: ws,
        live: applyChannelEvent(
          before.connection === ws ? before.live : emptyLive,
          event,
          myId ?? 0n,
        ),
      })),
    [ws, myId],
  );

  const history = useInfiniteQuery({
    queryKey: ["channel-history", userId, serverId, id],
    enabled: ws !== null,
    initialPageParam: 0n,
    queryFn: ({ pageParam }) => {
      if (!ws) throw new Error("Chat is offline");
      return channelHistory(ws, channelId, pageParam);
    },
    getNextPageParam: (page) => (page.nextBeforeId === 0n ? undefined : page.nextBeforeId),
    retry: false,
  });
  const { refetch, fetchNextPage } = history;
  useEffect(() => {
    if (!ws) return;
    const unsubscribe = onChannelEvent(ws, channelId, receive);
    void refetch({ cancelRefetch: false });
    return unsubscribe;
  }, [ws, channelId, receive, refetch]);

  const pages = history.data?.pages;
  const messages = useMemo(() => channelMessages(pages ?? [], live), [pages, live]);
  const authors = useMemo(
    () =>
      new Map(
        [...(pages ?? []).flatMap((page) => page.messages), ...live.created.values()].map((m) => [
          m.authorId,
          { name: m.authorName, isBot: m.authorIsBot },
        ]),
      ),
    [pages, live.created],
  );

  async function change(...args: RequestArgs) {
    try {
      if (!ws) throw new Error("Chat is offline");
      receive(await changeChannel(ws, ...args));
      setError(null);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e : new Error(String(e)));
      return false;
    }
  }

  async function loadUntil(messageId: bigint): Promise<boolean | undefined> {
    if (!history.isSuccess) return;
    let loaded = history.data.pages;
    let more = history.hasNextPage;
    for (let page = 0; page <= MAX_JUMP_PAGES; page++) {
      const seen = loaded.flatMap((p) => p.messages);
      if (seen.some((m) => m.id === messageId)) return true;
      if (!more || seen.some((m) => m.id < messageId)) return false;
      const next = await fetchNextPage({ cancelRefetch: false });
      if (!next.isSuccess) return;
      loaded = next.data.pages;
      more = next.hasNextPage;
    }
    return;
  }

  return {
    ws,
    myId,
    history,
    messages,
    deleted: useMemo(() => [...live.deleted], [live.deleted]),
    authors,
    error,
    clearError: () => setError(null),
    send: (text: string, nonce: string, attachmentIds: bigint[], replyTo: bigint) =>
      change("sendChannelMessage", { channelId, text, nonce, attachmentIds, replyTo }),
    edit: (messageId: bigint, text: string) =>
      change("editChannelMessage", { channelId, messageId, text }),
    remove: (messageId: bigint) => change("deleteChannelMessage", { channelId, messageId }),
    toggleReaction: (messageId: bigint, emoji: string) => {
      const chips = messages.find((m) => m.id === messageId)?.reactions;
      const mine = chips?.some((r) => r.emoji === emoji && r.me);
      const value = { channelId, messageId, emoji };
      return mine ? change("removeChannelReaction", value) : change("addChannelReaction", value);
    },
    reactors: async (messageId: bigint, emoji: string) =>
      ws ? channelReactors(ws, channelId, messageId, emoji) : [],
    loadUntil,
  };
}
