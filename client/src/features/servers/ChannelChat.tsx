import { useInfiniteQuery, useMutation } from "@tanstack/react-query";
import { Hash } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button, ErrorText } from "@/components/form";

import { channelHistory, onChannelMessage, sendChannelMessage } from "../../api/channel-messages";
import { isServerUnavailable } from "../../api/server-access";
import { Markdown } from "../../components/Markdown";
import type { ChannelMessage } from "../../gen/v1/messages_pb";
import { formatDay } from "../../lib/time";
import { useAuth } from "../../stores/auth";
import { useConnection } from "../../stores/connection";
import { groupMessages } from "../chat/groupMessages";
import { DayDivider, MessageFrame, MessageText } from "../chat/MessageFrame";
import { Composer } from "../composer/Composer";
import { BlockedMessage } from "../safety/BlockedMessage";

export function ChannelChat({
  channelId: id,
  serverId,
  name,
  onUnavailable,
}: {
  channelId: string;
  serverId: string;
  name: string;
  onUnavailable: () => void;
}) {
  const channelId = BigInt(id);
  const userId = useAuth((state) => state.user?.id);
  const ws = useConnection((state) => state.ws);
  const [live, setLive] = useState(() => ({
    connection: ws,
    messages: new Map<bigint, ChannelMessage>(),
  }));
  const receive = (message: ChannelMessage) =>
    setLive((current) => ({
      connection: ws,
      messages: new Map(current.connection === ws ? current.messages : []).set(message.id, message),
    }));
  const [nonce, setNonce] = useState(newNonce);
  const bottom = useRef<HTMLDivElement>(null);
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
  const { refetch } = history;
  useEffect(() => {
    if (!ws) return;
    const unsubscribe = onChannelMessage(ws, channelId, (message) =>
      setLive((current) => ({
        connection: ws,
        messages: new Map(current.connection === ws ? current.messages : []).set(
          message.id,
          message,
        ),
      })),
    );
    void refetch({ cancelRefetch: false });
    return unsubscribe;
  }, [ws, channelId, refetch]);

  const send = useMutation({
    mutationFn: async (text: string) => {
      if (!ws) throw new Error("Chat is offline");
      return sendChannelMessage(ws, channelId, text, nonce);
    },
    onSuccess: (message) => {
      receive(message);
      setNonce(newNonce());
    },
  });

  const unavailable = isServerUnavailable(history.error) || isServerUnavailable(send.error);
  useEffect(() => {
    if (unavailable) onUnavailable();
  }, [unavailable, onUnavailable]);

  const messages = new Map(live.connection === ws ? live.messages : []);
  for (const page of history.data?.pages ?? []) {
    for (const message of page.messages) messages.set(message.id, message);
  }
  const ordered = [...messages.values()].sort((a, b) => (a.id > b.id ? -1 : 1));
  const newest = ordered[0]?.id;
  ordered.reverse();
  useEffect(() => {
    if (newest !== undefined) bottom.current?.scrollIntoView({ block: "nearest" });
  }, [newest]);
  const rows = groupMessages(ordered);

  if (unavailable)
    return (
      <p className="m-auto p-4 text-fg-muted" role="status">
        This server is no longer available.
      </p>
    );

  return (
    <>
      <div aria-label="Channel messages" className="min-h-0 flex-1 overflow-y-auto pb-4">
        <div className="flex min-h-full flex-col justify-end">
          {!ws && <p className="px-4 pt-4 text-sm text-fg-subtle">Connecting…</p>}
          {ws && history.isPending && (
            <p className="px-4 pt-4 text-sm text-fg-subtle">Loading messages…</p>
          )}
          {history.isError && (
            <div className="space-y-2 px-4 pt-4">
              <ErrorText error={history.error} />
              <Button variant="ghost" onClick={() => void refetch()} disabled={!ws}>
                Retry
              </Button>
            </div>
          )}
          {!history.isError && (
            <>
              {history.hasNextPage ? (
                <div className="px-4 pt-4">
                  <Button
                    variant="ghost"
                    disabled={!ws || history.isFetching}
                    onClick={() => void history.fetchNextPage()}
                  >
                    Load older messages
                  </Button>
                </div>
              ) : (
                history.isSuccess && (
                  <div className="mx-4 mt-8 mb-2 space-y-2 rounded-2xl border border-border bg-surface-1 p-5 sm:p-6">
                    <span className="grid size-16 place-items-center rounded-[30%] bg-brand/10 ring-1 ring-brand/20 ring-inset">
                      <Hash className="size-8 text-brand-text" />
                    </span>
                    <h2 className="font-display break-words text-2xl font-bold tracking-tight sm:text-3xl">
                      Welcome to #{name}
                    </h2>
                    <p className="text-muted-foreground">
                      This is the start of the #{name} channel.
                    </p>
                  </div>
                )
              )}
              {rows.map(({ message, time, header, dayDivider }) => (
                <div key={message.id.toString()}>
                  {dayDivider && <DayDivider>{formatDay(time)}</DayDivider>}
                  <BlockedMessage authorId={message.authorId}>
                    <MessageFrame
                      head={header}
                      authorId={message.authorId}
                      authorName={message.authorName}
                      time={time}
                    >
                      <MessageText>
                        <Markdown text={message.text} />
                      </MessageText>
                    </MessageFrame>
                  </BlockedMessage>
                </div>
              ))}
              <div ref={bottom} />
            </>
          )}
        </div>
      </div>
      {send.error && (
        <div className="px-4 pb-1">
          <ErrorText error={send.error} />
        </div>
      )}
      <Composer
        draftKey={`channel:${id}`}
        placeholder={`Message #${name}`}
        disabled={!ws || history.isError}
        onType={() => {
          setNonce(newNonce());
          if (send.isError) send.reset();
        }}
        onSend={async (text) => {
          try {
            await send.mutateAsync(text);
            return true;
          } catch {
            return false;
          }
        }}
      />
    </>
  );
}

function newNonce() {
  return crypto.getRandomValues(new Uint32Array(4)).join("-");
}
