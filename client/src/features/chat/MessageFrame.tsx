import { type ComponentProps, type ReactNode } from "react";

import { Avatar } from "@/components/Avatar";
import { ProfileTrigger } from "@/features/profile/ProfileTrigger";
import { formatClock, formatStamp } from "@/lib/time";
import { cn } from "@/lib/utils";

export function MessageFrame({
  head,
  authorId,
  authorName,
  time,
  quote,
  badge,
  active = false,
  className,
  children,
  ...props
}: {
  head: boolean;
  authorId: bigint;
  authorName: string;
  time: Date;
  quote?: ReactNode;
  badge?: ReactNode;
  active?: boolean;
  children: ReactNode;
} & ComponentProps<"div">) {
  return (
    <div
      {...props}
      className={cn(
        "group/msg relative mx-1 rounded-lg px-3 transition-colors duration-150 outline-none hover:bg-surface-1 sm:mx-2 sm:px-4 focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-inset",
        head ? "mt-3 pt-1 pb-0.5" : "py-0.5",
        active && "bg-surface-1",
        className,
      )}
    >
      {head && quote}
      <div className="flex gap-3">
        <div className="w-10 shrink-0">
          {head ? (
            <ProfileTrigger
              userId={authorId}
              label={authorName}
              className="mt-0.5 block rounded-full"
            >
              <Avatar userId={authorId} size="md" />
            </ProfileTrigger>
          ) : (
            <time
              dateTime={time.toISOString()}
              title={formatStamp(time)}
              className="hidden pt-1 text-center text-[10px] text-muted-foreground/70 tabular-nums group-hover/msg:block"
            >
              {formatClock(time)}
            </time>
          )}
        </div>
        <div className="min-w-0 flex-1">
          {head && (
            <div className="flex items-baseline gap-2">
              <ProfileTrigger
                userId={authorId}
                className="text-sm font-bold text-foreground hover:underline"
              >
                {authorName}
              </ProfileTrigger>
              <time
                dateTime={time.toISOString()}
                className="text-[11px] text-muted-foreground tabular-nums"
              >
                {formatStamp(time)}
              </time>
              {badge}
            </div>
          )}
          {children}
        </div>
      </div>
    </div>
  );
}

export function MessageText({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div
      className={cn(
        "text-[15px] leading-relaxed whitespace-pre-wrap text-foreground/90 [overflow-wrap:anywhere]",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function DayDivider({ children }: { children: ReactNode }) {
  return (
    <div
      role="separator"
      className="mt-5 mb-1 flex items-center gap-3 px-4 sm:px-6 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase"
    >
      <span className="h-px flex-1 bg-border" />
      {children}
      <span className="h-px flex-1 bg-border" />
    </div>
  );
}
