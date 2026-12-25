import { useLayoutEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";

import { formatDay } from "../../lib/time";
import { type ChatMessage, useChat } from "../../stores/chat";
import { useConnection } from "../../stores/connection";
import { BlockedMessage } from "../safety/BlockedMessage";
import { DeleteDialog } from "./DeleteDialog";
import { groupMessages } from "./groupMessages";
import { messageDomId } from "./jumpTo";
import { DayDivider } from "./MessageFrame";
import { MessageRow } from "./MessageRow";
import { isNearBottom } from "./nearBottom";

const LOAD_OLDER_PX = 300;
const rowKey = (m?: ChatMessage) => m && (m.nonce ?? m.id.toString());

export function MessageList({
  conversationId,
  myId,
  intro,
}: {
  conversationId: bigint;
  myId?: bigint;
  intro: React.ReactNode;
}) {
  const messages = useChat((s) => s.messages[conversationId.toString()]);
  const rows = useMemo(() => groupMessages(messages ?? []), [messages]);
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const fromBottom = useRef(0);
  const shown = useRef<{ first?: string; last?: string }>({});
  const startReached = useChat((s) => s.startReached[conversationId.toString()]);
  const loadOlder = useChat((s) => s.loadOlder);
  const ws = useConnection((s) => s.ws);
  const remove = useChat((s) => s.remove);
  const [deleting, setDeleting] = useState<ChatMessage | null>(null);
  const [lastRow] = [...rows].reverse();
  const last = lastRow?.message;
  const firstKey = rowKey(rows[0]?.message);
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
    pinned.current = true;
  }, [conversationId]);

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
      onScroll={(e) => {
        const el = e.currentTarget;
        pinned.current = isNearBottom(el);
        fromBottom.current = el.scrollHeight - el.scrollTop;
        if (ws && el.scrollTop < LOAD_OLDER_PX) void loadOlder(ws, conversationId);
      }}
      className="flex-1 overflow-y-auto pb-4"
    >
      <div className="flex min-h-full flex-col justify-end">
        {startReached && <div className="px-4 pt-8 pb-2">{intro}</div>}
        {startReached === false && (
          <div className="px-4 pt-4">
            <Button
              variant="ghost"
              disabled={!ws}
              onClick={() => ws && void loadOlder(ws, conversationId)}
            >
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
                conversationId={conversationId}
                onDelete={setDeleting}
              />
            </BlockedMessage>
          </div>
        ))}
      </div>
      <DeleteDialog
        message={deleting}
        onConfirm={() => deleting && ws && void remove(ws, deleting.id)}
        onClose={() => setDeleting(null)}
      />
    </div>
  );
}
