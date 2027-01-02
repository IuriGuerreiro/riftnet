import { Hash } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useReadChannel } from "@/api/server-unread";
import { Button, ErrorText } from "@/components/form";

import { isChannelUnavailable, isServerUnavailable } from "../../api/server-access";
import { useServerMembers } from "../../api/servers";
import { BotBadge } from "../chat/MessageFrame";
import { MessageTimeline } from "../chat/MessageTimeline";
import { Composer } from "../composer/Composer";
import { useAttachmentUpload } from "../composer/useAttachmentUpload";
import { useNameFor } from "../session/useRealtime";
import { memberLook } from "./permissions";
import { useChannelMessages } from "./useChannelMessages";

export function ChannelChat({
  channelId: id,
  serverId,
  name,
  canPost,
  onUnavailable,
  onChannelUnavailable,
}: {
  channelId: string;
  serverId: string;
  name: string;
  canPost: boolean;
  onUnavailable: () => void;
  onChannelUnavailable: () => void;
}) {
  const chat = useChannelMessages(serverId, id);
  const { ws, history, messages, authors, error } = chat;
  const [pinned, setPinned] = useState(true);
  useReadChannel(serverId, id, pinned && history.isSuccess ? messages.at(-1)?.id : undefined);
  const members = useServerMembers(serverId, "members").data;
  const profileName = useNameFor();
  const uploads = useAttachmentUpload(BigInt(id));
  const [replyingTo, setReplyingTo] = useState<bigint | null>(null);
  const attempt = useRef({ content: "", nonce: "" });
  const reply = messages.find((m) => m.id === replyingTo);
  const memberOf = (userId: bigint) => members?.find((m) => m.id === userId.toString());
  const nameFor = (userId: bigint) =>
    memberOf(userId)?.name ?? authors.get(userId)?.name ?? profileName(userId);

  const unavailable = isServerUnavailable(history.error) || isServerUnavailable(error);
  useEffect(() => {
    if (unavailable) onUnavailable();
  }, [unavailable, onUnavailable]);

  const hidden = isChannelUnavailable(history.error) || isChannelUnavailable(error);
  useEffect(() => {
    if (hidden) onChannelUnavailable();
  }, [hidden, onChannelUnavailable]);

  if (unavailable || hidden)
    return (
      <p className="m-auto p-4 text-fg-muted" role="status">
        {hidden ? "You can't open this channel." : "This server is no longer available."}
      </p>
    );

  async function send(text: string, attachmentIds: bigint[]) {
    const files = uploads.files.map((f) => [f.name, f.size, f.lastModified]);
    const content = JSON.stringify([text, reply?.id.toString(), files]);
    // INVARIANT: sending the same thing again after a failure keeps its nonce, so it can't post twice.
    if (attempt.current.content !== content)
      attempt.current = { content, nonce: crypto.randomUUID() };
    const sent = await chat.send(text, attempt.current.nonce, attachmentIds, reply?.id ?? 0n);
    if (sent) {
      attempt.current = { content: "", nonce: "" };
      setReplyingTo((now) => (now === reply?.id ? null : now));
    }
    return sent;
  }

  const status = (
    <>
      {!ws && <p className="px-4 pt-4 text-sm text-fg-subtle">Connecting…</p>}
      {ws && history.isPending && (
        <p className="px-4 pt-4 text-sm text-fg-subtle">Loading messages…</p>
      )}
      {history.isError && (
        <div className="space-y-2 px-4 pt-4">
          <ErrorText error={history.error} />
          <Button variant="ghost" onClick={() => void history.refetch()} disabled={!ws}>
            Retry
          </Button>
        </div>
      )}
    </>
  );

  return (
    <>
      <MessageTimeline
        onPinnedChange={setPinned}
        label="Channel messages"
        messages={messages}
        deleted={chat.deleted}
        myId={chat.myId}
        online={!!ws}
        writable={canPost}
        startReached={history.data && !history.hasNextPage}
        onLoadOlder={() => {
          if (history.hasNextPage && !history.isFetching) void history.fetchNextPage();
        }}
        intro={
          <div className="space-y-2">
            <span className="grid size-16 place-items-center rounded-[30%] bg-surface-2 ring-1 ring-white/[0.06] ring-inset">
              <Hash className="size-8" />
            </span>
            <h2 className="font-display text-3xl font-bold">Welcome to #{name}</h2>
            <p className="text-muted-foreground">This is the start of the #{name} channel.</p>
          </div>
        }
        status={status}
        nameFor={nameFor}
        badgeFor={(userId) => authors.get(userId)?.isBot && <BotBadge />}
        memberFor={(userId) => memberLook(memberOf(userId))}
        actions={{ ...chat, reply: setReplyingTo }}
      />
      {error && (
        <div className="px-4 pb-1">
          <ErrorText error={error} />
        </div>
      )}
      {canPost ? (
        <Composer
          draftKey={`channel:${id}`}
          placeholder={`Message #${name}`}
          disabled={!ws || (history.isError && !history.data)}
          replyTo={reply ? { name: nameFor(reply.authorId), text: reply.text } : null}
          onCancelReply={() => setReplyingTo(null)}
          uploads={uploads}
          onType={() => error && chat.clearError()}
          onSend={send}
        />
      ) : (
        <p className="mx-4 mb-4 rounded-lg bg-surface-1 px-4 py-3 text-sm text-muted-foreground">
          You can read #{name}, but your roles can't post here.
        </p>
      )}
    </>
  );
}
