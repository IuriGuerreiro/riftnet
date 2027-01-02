import { type ReactNode, useLayoutEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";

import { formatDay } from "../../lib/time";
import { type ChatMessage, replyTarget } from "../../stores/chat";
import { BlockedMessage } from "../safety/BlockedMessage";
import { DeleteDialog } from "./DeleteDialog";
import { groupMessages } from "./groupMessages";
import { messageDomId } from "./jumpTo";
import type { MessageActions } from "./messageActions";
import { DayDivider, type MemberLook } from "./MessageFrame";
import { MessageRow } from "./MessageRow";
import { isNearBottom } from "./nearBottom";
import { ReplyQuote } from "./ReplyQuote";

const LOAD_OLDER_PX = 300;
const rowKey = (m?: ChatMessage) => m && (m.nonce ?? m.id.toString());

export function MessageTimeline({
  label,
  messages,
  deleted,
  myId,
  online,
  writable = true,
  startReached,
  onLoadOlder,
  onPinnedChange,
  intro,
  status,
  nameFor,
  badgeFor,
  memberFor,
  actions,
}: {
  label?: string;
  messages: ChatMessage[];
  deleted?: bigint[];
  myId?: bigint;
  online: boolean;
  writable?: boolean;
  startReached: boolean | undefined;
  onLoadOlder: () => void;
  onPinnedChange?: (pinned: boolean) => void;
  intro: ReactNode;
  status?: ReactNode;
  nameFor: (id: bigint) => string;
  badgeFor?: (id: bigint) => ReactNode;
  memberFor?: (id: bigint) => MemberLook;
  actions: MessageActions;
}) {
  const rows = useMemo(() => groupMessages(messages), [messages]);
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const fromBottom = useRef(0);
  const shown = useRef<{ first?: string; last?: string }>({});
  const [deleting, setDeleting] = useState<ChatMessage | null>(null);
  const last = messages.at(-1);
  const firstKey = rowKey(messages[0]);
  const lastKey = rowKey(last);
  const lastIsMine = last?.authorId === myId;

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      if (pinned.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const { first, last: previousLast } = shown.current;
    shown.current = { first: firstKey, last: lastKey };
    if (pinned.current || (lastIsMine && lastKey !== previousLast)) el.scrollTop = el.scrollHeight;
    else if (firstKey !== first) el.scrollTop = el.scrollHeight - fromBottom.current;
  }, [rows, firstKey, lastKey, lastIsMine]);

  return (
    <div
      ref={scroller}
      aria-label={label}
      onScroll={(e) => {
        const el = e.currentTarget;
        pinned.current = isNearBottom(el);
        onPinnedChange?.(pinned.current);
        fromBottom.current = el.scrollHeight - el.scrollTop;
        if (online && el.scrollTop < LOAD_OLDER_PX) onLoadOlder();
      }}
      className="min-h-0 flex-1 overflow-y-auto pb-4"
    >
      <div className="flex min-h-full flex-col justify-end">
        {status}
        {startReached && <div className="px-4 pt-8 pb-2">{intro}</div>}
        {startReached === false && (
          <div className="px-4 pt-4">
            <Button variant="ghost" disabled={!online} onClick={onLoadOlder}>
              Load older messages
            </Button>
          </div>
        )}
        {rows.map(({ message: m, time, header, dayDivider }) => (
          <div key={rowKey(m)}>
            {dayDivider && <DayDivider>{formatDay(time)}</DayDivider>}
            <BlockedMessage
              authorId={m.authorId}
              domId={m.id !== 0n ? messageDomId(m.id) : undefined}
            >
              <MessageRow
                m={m}
                mine={m.authorId === myId}
                header={header}
                time={time}
                online={online}
                writable={writable}
                nameFor={nameFor}
                badge={badgeFor?.(m.authorId)}
                member={memberFor?.(m.authorId)}
                quote={
                  m.replyTo !== undefined && (
                    <ReplyQuote
                      replyTo={m.replyTo}
                      target={replyTarget(messages, deleted, m.replyTo)}
                      nameFor={nameFor}
                      loadUntil={actions.loadUntil}
                    />
                  )
                }
                actions={actions}
                onDelete={setDeleting}
              />
            </BlockedMessage>
          </div>
        ))}
      </div>
      <DeleteDialog
        message={deleting}
        nameFor={nameFor}
        onConfirm={() => deleting && void actions.remove(deleting.id)}
        onClose={() => setDeleting(null)}
      />
    </div>
  );
}
