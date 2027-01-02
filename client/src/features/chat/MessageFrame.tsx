import { type ComponentProps, type ReactNode } from "react";

import { Avatar } from "@/components/Avatar";
import { ProfileTrigger } from "@/features/profile/ProfileTrigger";
import { readableNameColor } from "@/lib/color";
import { formatClock, formatStamp } from "@/lib/time";
import { cn } from "@/lib/utils";
import { useProfile } from "@/stores/profiles";

export interface MemberLook {
  nickname?: string;
  nameColor?: string;
}

export function MessageFrame({
  head,
  authorId,
  authorName,
  member,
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
  member?: MemberLook;
  time: Date;
  quote?: ReactNode;
  badge?: ReactNode;
  active?: boolean;
  children: ReactNode;
} & ComponentProps<"div">) {
  const profile = useProfile(authorId);
  const nameColor = profile ? profile.nameColor : member?.nameColor;
  return (
    <div
      {...props}
      className={cn(
        "group/msg relative px-4 transition-colors duration-700 outline-none hover:bg-white/[0.025] focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-inset",
        head ? "mt-3 pt-1 pb-0.5" : "py-0.5",
        active && "bg-white/[0.025]",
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
              nickname={member?.nickname}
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
                nickname={member?.nickname}
                style={{ color: readableNameColor(nameColor) }}
                className="text-[15px] font-semibold text-foreground hover:underline"
              >
                {authorName}
              </ProfileTrigger>
              <time dateTime={time.toISOString()} className="text-[11px] text-muted-foreground">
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

export function BotBadge() {
  return (
    <span className="rounded bg-brand/15 px-1 text-[10px] font-semibold text-brand uppercase">
      Bot
    </span>
  );
}

export function DayDivider({ children }: { children: ReactNode }) {
  return (
    <div
      role="separator"
      className="mt-4 flex items-center gap-3 px-4 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase"
    >
      <span className="h-px flex-1 bg-border" />
      {children}
      <span className="h-px flex-1 bg-border" />
    </div>
  );
}
