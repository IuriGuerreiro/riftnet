import { CornerUpLeft } from "lucide-react";
import { useState } from "react";

import { Avatar } from "@/components/Avatar";

import type { ReplyTarget } from "../../stores/chat";
import { useIsBlocked } from "../../stores/safety";
import { jumpTo } from "./jumpTo";
import type { MessageActions } from "./messageActions";

export function ReplyQuote({
  replyTo,
  target: found,
  nameFor,
  loadUntil,
}: {
  replyTo: bigint;
  target: ReplyTarget;
  nameFor: (id: bigint) => string;
  loadUntil: MessageActions["loadUntil"];
}) {
  const [gone, setGone] = useState(false);
  const target = gone ? ({ state: "deleted" } as const) : found;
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
        if (jumpTo(replyTo)) return;
        const loaded = await loadUntil(replyTo);
        if (loaded) setTimeout(() => jumpTo(replyTo), 50);
        else if (loaded === false) setGone(true);
      }}
      className="relative mb-0.5 flex max-w-full items-center gap-1.5 pl-[52px] text-left text-xs text-muted-foreground before:absolute before:top-1/2 before:left-[19px] before:h-2.5 before:w-7 before:rounded-tl-md before:border-t-2 before:border-l-2 before:border-surface-4 hover:text-foreground"
    >
      {target.state === "loaded" ? (
        <>
          <Avatar userId={target.message.authorId} size="2xs" />
          <span className="shrink-0 font-semibold text-foreground/85">
            {nameFor(target.message.authorId)}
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
