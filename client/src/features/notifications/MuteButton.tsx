import { Bell, BellOff } from "lucide-react";
import { useEffect } from "react";

import { IconButton } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { useNotificationPrefs } from "./prefs";

export function MuteButton({ conversationId }: { conversationId: bigint }) {
  const id = conversationId.toString();
  const muted = useNotificationPrefs((s) => s.muted[id]?.muted ?? false);
  const { isMuted, setMuted } = useNotificationPrefs();
  useEffect(() => {
    void isMuted(conversationId);
  }, [conversationId, isMuted]);
  const label = muted ? "Unmute notifications" : "Mute notifications";

  return (
    <IconButton
      label={label}
      aria-pressed={muted}
      onClick={() => void setMuted(conversationId, !muted)}
      className={cn(
        "grid size-8 place-items-center rounded-md transition-colors hover:bg-accent hover:text-foreground",
        muted ? "text-foreground" : "text-muted-foreground",
      )}
    >
      {muted ? <BellOff className="size-[18px]" /> : <Bell className="size-[18px]" />}
    </IconButton>
  );
}
