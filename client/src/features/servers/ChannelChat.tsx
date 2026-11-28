import { useInfiniteQuery, useMutation } from "@tanstack/react-query";
import { Hash, SendHorizontal } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { channelHistory, onChannelMessage, sendChannelMessage } from "../../api/channel-messages";
import { isServerUnavailable } from "../../api/server-access";
import { Button, ErrorText, IconButton } from "../../components/legacy-ui";
import { cn } from "../../components/legacy-ui/cn";
import { Markdown } from "../../components/Markdown";
import type { ChannelMessage } from "../../gen/v1/messages_pb";
import { formatDay } from "../../lib/time";
import { useAuth } from "../../stores/auth";
import { useConnection } from "../../stores/connection";
import { groupMessages } from "../chat/groupMessages";
import { DayDivider, MessageFrame, MessageText } from "../chat/MessageFrame";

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
  const [draft, setDraft] = useState("");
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
      setDraft("");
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
  const submit = () => {
    if (ws && !send.isPending && draft.trim()) send.mutate(draft);
  };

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
                  <div className="space-y-2 px-4 pt-8 pb-2">
                    <span className="grid size-16 place-items-center rounded-[30%] bg-surface-2 ring-1 ring-white/[0.06] ring-inset">
                      <Hash className="size-8" />
                    </span>
                    <h2 className="font-display text-3xl font-bold">Welcome to #{name}</h2>
                    <p className="text-muted-foreground">
                      This is the start of the #{name} channel.
                    </p>
                  </div>
                )
              )}
              {rows.map(({ message, time, header, dayDivider }) => (
                <div key={message.id.toString()}>
                  {dayDivider && <DayDivider>{formatDay(time)}</DayDivider>}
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
                </div>
              ))}
              <div ref={bottom} />
            </>
          )}
        </div>
      </div>
      <form
        className="shrink-0 px-4 pb-6"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        {send.error && (
          <div className="rounded-t-panel bg-surface-3 px-4 pt-3 text-xs">
            <ErrorText error={send.error} />
          </div>
        )}
        <div
          className={cn(
            "flex items-end gap-1 bg-surface-3 pl-4 pr-2",
            send.error ? "rounded-b-panel" : "rounded-panel",
          )}
        >
          <textarea
            rows={1}
            aria-label={`Message #${name}`}
            placeholder={`Message #${name}`}
            value={draft}
            maxLength={4000}
            disabled={send.isPending}
            onChange={(event) => {
              setDraft(event.target.value);
              setNonce(newNonce());
              if (send.isError) send.reset();
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                submit();
              }
            }}
            className="max-h-60 min-w-0 flex-1 resize-none bg-transparent py-3 text-[15px] leading-relaxed text-fg outline-none placeholder:text-fg-subtle"
          />
          <IconButton
            type="submit"
            label="Send message"
            icon={<SendHorizontal size={20} />}
            disabled={!ws || send.isPending || !draft.trim() || history.isError}
            className="mb-1.5 hover:text-brand-text"
          />
        </div>
      </form>
    </>
  );
}

function newNonce() {
  return crypto.getRandomValues(new Uint32Array(4)).join("-");
}
