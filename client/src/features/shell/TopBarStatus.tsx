import { Bell, MessageSquare, UserPlus } from "lucide-react";
import { useState } from "react";

import { Avatar } from "@/components/Avatar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useNameFor } from "@/features/session/useRealtime";
import { otherMember } from "@/features/sidebar/conversation";
import { cn } from "@/lib/utils";
import { isGroup, useChat } from "@/stores/chat";
import { useConnection } from "@/stores/connection";
import { useFriends } from "@/stores/friends";
import { PresenceStatus, usePresence } from "@/stores/presence";

import { useOpenPlace } from "./useOpen";

function OnlineStack({ ids }: { ids: string[] }) {
  return (
    <span className="hidden -space-x-1.5 lg:flex">
      {ids.slice(0, 3).map((id) => (
        <span key={id} className="rounded-full ring-2 ring-ink">
          <Avatar userId={id} size="xs" />
        </span>
      ))}
    </span>
  );
}

export function TopBarStatus() {
  const me = useConnection((s) => s.user);
  const friends = useFriends((s) => s.list.friends);
  const incoming = useFriends((s) => s.list.incoming);
  const accept = useFriends((s) => s.accept);
  const decline = useFriends((s) => s.deleteRequest);
  const statuses = usePresence((s) => s.statuses);
  const conversations = useChat((s) => s.conversations);
  const unread = conversations.filter((c) => c.unreadCount > 0);
  const nameFor = useNameFor();
  const go = useOpenPlace();
  const [open, setOpen] = useState(false);

  const online = friends
    .map((f) => f.user.id)
    .filter((id) => (statuses[id] ?? PresenceStatus.OFFLINE) !== PresenceStatus.OFFLINE);
  const count = incoming.length + unread.length;

  return (
    <div className="flex items-center justify-end gap-1">
      <button
        type="button"
        title="Friends online"
        onClick={go.friends}
        className="flex h-7 items-center gap-2 rounded-lg px-2 text-xs font-medium whitespace-nowrap text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground"
      >
        <OnlineStack ids={online} />
        <span>
          <span className="text-foreground">{online.length}</span>
          <span className="max-sm:sr-only"> online</span>
        </span>
      </button>
      <span className="mx-1 h-4 w-px bg-surface-3 max-sm:hidden" />
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={`Notifications${count ? ` (${count} unread)` : ""}`}
            className={cn(
              "relative grid size-7 place-items-center rounded-lg transition-colors",
              open
                ? "bg-surface-2 text-foreground"
                : "text-muted-foreground hover:bg-surface-2 hover:text-foreground",
            )}
          >
            <Bell className="size-4" />
            {count > 0 && (
              <span className="absolute -top-0.5 -right-0.5 grid h-3.5 min-w-3.5 place-items-center rounded-full border-2 border-ink bg-danger-fill px-0.5 text-[9px] leading-none font-bold text-white">
                {count > 99 ? "99+" : count}
              </span>
            )}
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="end"
          sideOffset={8}
          className="w-[380px] max-w-[calc(100vw-1rem)] p-0"
        >
          <div className="border-b border-border px-4 py-3">
            <p className="text-sm font-semibold">Notifications</p>
          </div>
          <div className="max-h-[420px] overflow-y-auto p-1.5">
            {count === 0 && (
              <p className="py-8 text-center text-sm text-muted-foreground">
                You're all caught up.
              </p>
            )}
            {incoming.map(({ user }) => (
              <div key={user.id} className="flex items-start gap-3 rounded-lg p-2.5">
                <span className="relative">
                  <Avatar userId={user.id} />
                  <span className="absolute -right-1 -bottom-1 grid size-[18px] place-items-center rounded-full border-2 border-popover bg-surface-3">
                    <UserPlus className="size-2.5" />
                  </span>
                </span>
                <span className="min-w-0 flex-1 text-[13px]">
                  <b className="font-semibold">{user.display_name ?? user.username ?? "Someone"}</b>
                  <span className="text-muted-foreground"> sent you a friend request</span>
                  <span className="mt-2 flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => void accept(user.id)}
                      className="rounded-md bg-brand-fill px-2.5 py-1 text-xs font-semibold text-on-brand"
                    >
                      Accept
                    </button>
                    <button
                      type="button"
                      onClick={() => void decline(user.id)}
                      className="rounded-md bg-surface-3 px-2.5 py-1 text-xs font-medium"
                    >
                      Ignore
                    </button>
                  </span>
                </span>
              </div>
            ))}
            {unread.map((c) => {
              const other = otherMember(c, me?.id);
              const title = isGroup(c) ? c.name : nameFor(other?.id);
              return (
                <button
                  key={c.id.toString()}
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    go.conversation(c.id);
                  }}
                  className="flex w-full items-start gap-3 rounded-lg p-2.5 text-left hover:bg-accent/60"
                >
                  <span className="relative">
                    <Avatar userId={isGroup(c) ? undefined : other?.id} />
                    <span className="absolute -right-1 -bottom-1 grid size-[18px] place-items-center rounded-full border-2 border-popover bg-surface-3">
                      <MessageSquare className="size-2.5" />
                    </span>
                  </span>
                  <span className="min-w-0 flex-1 text-[13px]">
                    <b className="block truncate font-semibold">{title}</b>
                    <span className="text-muted-foreground">
                      {c.unreadCount === 1 ? "1 new message" : `${c.unreadCount} new messages`}
                    </span>
                  </span>
                  <span className="mt-1.5 size-2 shrink-0 rounded-full bg-brand" />
                </button>
              );
            })}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
