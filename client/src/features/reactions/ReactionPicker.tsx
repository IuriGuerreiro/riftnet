import type { ReactNode } from "react";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { EmojiPicker } from "@/features/emoji/EmojiPicker";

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
      <PopoverContent side="top" align={align} sideOffset={8} className="w-auto p-0">
        <EmojiPicker
          onPick={(e) => {
            onPick(e);
            onOpenChange(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
