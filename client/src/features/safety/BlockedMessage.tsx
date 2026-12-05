import { type ReactNode, useState } from "react";

import { useIsBlocked } from "@/stores/safety";

export function BlockedMessage({
  authorId,
  domId,
  children,
}: {
  authorId: bigint | undefined;
  domId?: string;
  children: ReactNode;
}) {
  const blocked = useIsBlocked(authorId);
  const [revealed, setRevealed] = useState(false);
  if (!blocked || revealed) return children;
  return (
    <div
      id={domId}
      className="flex items-center gap-2 py-1 pr-4 pl-[68px] text-xs text-muted-foreground"
    >
      Blocked message
      <span aria-hidden>·</span>
      <button
        type="button"
        onClick={() => setRevealed(true)}
        className="font-medium underline-offset-2 hover:text-foreground hover:underline"
      >
        Show
      </button>
    </div>
  );
}
