import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export function SectionLabel({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="workspace-label flex items-center justify-between px-2 pt-4 pb-1.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
      <span className="flex items-center gap-1.5">{children}</span>
      {action}
    </div>
  );
}

export function CountPill({ count }: { count: number }) {
  return (
    <span className="grid h-[18px] min-w-[18px] shrink-0 place-items-center rounded-full bg-danger-fill px-1.5 text-[11px] font-bold text-white tabular-nums">
      {count > 99 ? "99+" : count}
    </span>
  );
}

export function IconToggle({
  label,
  on = false,
  danger = false,
  disabled = false,
  onClick,
  children,
}: {
  label: string;
  on?: boolean;
  danger?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={on}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "grid size-7 shrink-0 place-items-center rounded-md transition-colors disabled:opacity-40",
        danger && on
          ? "bg-destructive/15 text-destructive ring-1 ring-destructive/25 ring-inset hover:bg-destructive/25"
          : on
            ? "bg-brand/15 text-brand-text"
            : "text-muted-foreground hover:bg-white/[0.06] hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}
