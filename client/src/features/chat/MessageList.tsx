import { useLayoutEffect, useMemo, useRef, useState } from "react";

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
  const ws = useConnection((s) => s.ws);
  const remove = useChat((s) => s.remove);
  const [deleting, setDeleting] = useState<ChatMessage | null>(null);
  const [lastRow] = [...rows].reverse();
  const last = lastRow?.message;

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
    if (pinned.current || last?.authorId === myId) el.scrollTop = el.scrollHeight;
  }, [rows.length, last, myId]);

  return (
    <div
      ref={scroller}
      onScroll={(e) => {
        pinned.current = isNearBottom(e.currentTarget);
      }}
      className="flex-1 overflow-y-auto pb-4"
    >
      <div className="flex min-h-full flex-col justify-end">
        <div className="px-4 pt-8 pb-2">{intro}</div>
        {rows.map(({ message: m, time, header, dayDivider }) => (
          <div key={m.nonce ?? m.id.toString()}>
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
