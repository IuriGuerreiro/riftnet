import type { ReactNode } from "react";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { QUICK_EMOJIS } from "@/stores/reactions";

export function ReactionPicker({
  open,
  onOpenChange,
  onPick,
  align = "end",
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (emoji: string) => void;
  align?: "start" | "end";
  children: ReactNode;
}) {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent side="top" align={align} sideOffset={8} className="w-auto p-1.5">
        <div className="grid grid-cols-4 gap-0.5">
          {QUICK_EMOJIS.map((e) => (
            <button
              key={e}
              type="button"
              aria-label={`React with ${e}`}
              onClick={() => {
                onPick(e);
                onOpenChange(false);
              }}
              className="grid size-10 place-items-center rounded-lg text-2xl transition-transform hover:scale-110 hover:bg-accent focus-visible:bg-accent"
            >
              {e}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
