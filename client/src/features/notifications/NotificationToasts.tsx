import { Bell, Gamepad2, MessageSquare, Phone, UserPlus, X } from "lucide-react";
import { useEffect } from "react";

import { Avatar } from "@/components/Avatar";

import { useToasts } from "./deliver";
import type { Category, NotificationSpec } from "./policy";
import { useOpenTarget } from "./useNotifications";

const TOAST_MS = 6000;
const ICON: Record<Category, typeof Bell> = {
  messages: MessageSquare,
  incoming_calls: Phone,
  friend_requests: UserPlus,
  friend_activity: Gamepad2,
};

function Toast({ spec }: { spec: NotificationSpec }) {
  const dismiss = useToasts((s) => s.dismiss);
  const open = useOpenTarget();
  const Icon = ICON[spec.category];
  useEffect(() => {
    const timer = setTimeout(() => dismiss(spec.tag), TOAST_MS);
    return () => clearTimeout(timer);
  }, [spec, dismiss]);

  return (
    <div className="animate-in fade-in slide-in-from-bottom-2 pointer-events-auto flex w-80 max-w-[calc(100vw-2rem)] items-start gap-1 rounded-xl border border-white/[0.06] bg-popover p-1 shadow-xl shadow-black/40">
      <button
        type="button"
        onClick={() => {
          dismiss(spec.tag);
          open(spec.target);
        }}
        className="flex min-w-0 flex-1 items-start gap-3 rounded-lg p-2 text-left hover:bg-accent/60"
      >
        <span className="relative shrink-0">
          {spec.userId ? (
            <Avatar userId={spec.userId} />
          ) : (
            <span className="grid size-8 place-items-center rounded-full bg-surface-3">
              <Bell className="size-4" />
            </span>
          )}
          <span className="absolute -right-1 -bottom-1 grid size-[18px] place-items-center rounded-full border-2 border-popover bg-surface-3">
            <Icon className="size-2.5" />
          </span>
        </span>
        <span className="min-w-0 flex-1 text-[13px]">
          <b className="block truncate font-semibold">{spec.title}</b>
          <span className="line-clamp-2 text-muted-foreground">{spec.body}</span>
        </span>
      </button>
      <button
        type="button"
        aria-label="Dismiss notification"
        onClick={() => dismiss(spec.tag)}
        className="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-surface-2 hover:text-foreground"
      >
        <X className="size-3.5" />
      </button>
    </div>
  );
}

export function NotificationToasts() {
  const toasts = useToasts((s) => s.toasts);
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed right-4 bottom-4 z-50 flex flex-col items-end gap-2"
    >
      {toasts.map((t) => (
        <Toast key={t.tag} spec={t} />
      ))}
    </div>
  );
}
