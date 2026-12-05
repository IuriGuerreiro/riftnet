import { CornerUpLeft } from "lucide-react";
import { useState } from "react";

import { Avatar } from "@/components/Avatar";

import { replyTarget, useChat } from "../../stores/chat";
import { useConnection } from "../../stores/connection";
import { nameOf, useProfiles } from "../../stores/profiles";
import { useIsBlocked } from "../../stores/safety";
import { jumpTo } from "./jumpTo";

export function ReplyQuote({
  conversationId,
  replyTo,
}: {
  conversationId: bigint;
  replyTo: bigint;
}) {
  const ws = useConnection((s) => s.ws);
  const k = conversationId.toString();
  const messages = useChat((s) => s.messages[k]) ?? [];
  const deleted = useChat((s) => s.deleted[k]);
  const loadUntil = useChat((s) => s.loadUntil);
  const profiles = useProfiles((s) => s.byId);
  const [gone, setGone] = useState(false);
  const target = gone ? ({ state: "deleted" } as const) : replyTarget(messages, deleted, replyTo);
  const blocked = useIsBlocked(target.state === "loaded" ? target.message.authorId : undefined);
  if (target.state === "deleted")
    return (
      <div className="mb-0.5 flex items-center gap-1.5 pl-[52px] text-xs text-muted-foreground italic">
        <CornerUpLeft className="size-3 -scale-x-100" />
        Original message deleted
      </div>
    );

  return (
    <button
      type="button"
      onClick={async () => {
        if (jumpTo(replyTo) || !ws) return;
        if (await loadUntil(ws, conversationId, replyTo)) setTimeout(() => jumpTo(replyTo), 50);
        else setGone(true);
      }}
      className="relative mb-0.5 flex max-w-full items-center gap-1.5 pl-[52px] text-left text-xs text-muted-foreground before:absolute before:top-1/2 before:left-[19px] before:h-2.5 before:w-7 before:rounded-tl-md before:border-t-2 before:border-l-2 before:border-surface-4 hover:text-foreground"
    >
      {target.state === "loaded" ? (
        <>
          <Avatar userId={target.message.authorId} size="2xs" />
          <span className="shrink-0 font-semibold text-foreground/85">
            {nameOf(profiles[target.message.authorId.toString()])}
          </span>
          <span className="truncate">
            {blocked ? <i>Blocked message</i> : target.message.text || <i>Attachment</i>}
          </span>
        </>
      ) : (
        "Earlier message · Click to load"
      )}
    </button>
  );
}
