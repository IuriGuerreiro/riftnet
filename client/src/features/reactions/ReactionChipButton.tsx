import { useState } from "react";

import { Emoji } from "@/features/emoji/Emoji";
import { cn } from "@/lib/utils";

import { type ReactionChip, reactorsText } from "../../stores/reactions";

export function ReactionChipButton({
  r,
  disabled,
  nameFor,
  loadReactors,
  onToggle,
}: {
  r: ReactionChip;
  disabled: boolean;
  nameFor: (id: bigint) => string;
  loadReactors: () => Promise<bigint[]>;
  onToggle: () => void;
}) {
  const [who, setWho] = useState<{ count: number; ids: bigint[] } | null>(null);

  async function loadWho() {
    if (who?.count === r.count) return;
    try {
      setWho({ count: r.count, ids: await loadReactors() });
    } catch {
      setWho(null);
    }
  }
  const names = (who?.ids ?? []).map(nameFor);

  return (
    <button
      type="button"
      disabled={disabled}
      onMouseEnter={() => void loadWho()}
      onFocus={() => void loadWho()}
      onClick={onToggle}
      title={names.length ? `${reactorsText(names, r.count)} reacted with ${r.emoji}` : r.emoji}
      aria-pressed={r.me}
      className={cn(
        "group/chip flex h-7 items-center gap-1.5 rounded-lg border px-2 transition-all duration-150 active:scale-90 disabled:opacity-60",
        r.me
          ? "border-brand/45 bg-brand/15 text-foreground"
          : "border-transparent bg-surface-2 text-muted-foreground hover:border-surface-4 hover:text-foreground",
      )}
    >
      <Emoji
        emoji={r.emoji}
        size={18}
        className="transition-transform group-hover/chip:scale-110"
      />
      <span className="text-[13px] font-semibold tabular-nums">{r.count}</span>
    </button>
  );
}
