import { MessageSquarePlus, Plus, Users } from "lucide-react";

import { AvatarWithStatus } from "@/components/AvatarWithStatus";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ActivityLine } from "@/features/profile/ActivityLine";
import { useNameFor } from "@/features/session/useRealtime";
import { otherMember } from "@/features/sidebar/conversation";
import type { NewConversation } from "@/features/sidebar/NewConversationDialogs";
import type { Conversation } from "@/gen/v1/conversations_pb";
import { toneFor } from "@/lib/tone";
import { cn } from "@/lib/utils";
import { isGroup, useChat } from "@/stores/chat";
import { useConnection } from "@/stores/connection";
import { useFriends } from "@/stores/friends";
import { useUi } from "@/stores/ui";

import { FriendsTab, RequestsTab } from "./FriendsTabs";
import { CountPill, SectionLabel } from "./parts";

const row =
  "group/row flex min-h-[42px] w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors";
const rowActive = "bg-surface-2 ring-1 ring-white/[0.06] ring-inset";

function GroupAvatar({ id }: { id: string }) {
  const tone = toneFor(id);
  return (
    <span
      className="grid size-8 shrink-0 place-items-center rounded-[30%] ring-1 ring-white/[0.09] ring-inset"
      style={{ background: tone.bg, color: tone.fg }}
    >
      <Users className="size-4" />
    </span>
  );
}

function DmRow({
  c,
  active,
  myId,
  onOpen,
}: {
  c: Conversation;
  active: boolean;
  myId: bigint | undefined;
  onOpen: () => void;
}) {
  const nameFor = useNameFor();
  const other = otherMember(c, myId);
  const group = isGroup(c);
  const unread = c.unreadCount > 0 && !active;
  return (
    <button
      type="button"
      aria-current={active ? "page" : undefined}
      onClick={onOpen}
      className={cn(row, active ? rowActive : "hover:bg-white/[0.04]")}
    >
      {group ? (
        <GroupAvatar id={c.id.toString()} />
      ) : (
        <AvatarWithStatus userId={other?.id} ringClass="border-ink" />
      )}
      <span className="min-w-0 flex-1">
        <span
          className={cn(
            "block truncate text-[13.5px] leading-snug",
            active || unread
              ? "font-semibold text-foreground"
              : "text-foreground/70 group-hover/row:text-foreground/90",
          )}
        >
          {group ? c.name : nameFor(other?.id)}
        </span>
        {group ? (
          <span className="block truncate text-xs text-muted-foreground">
            {c.members.length} members
          </span>
        ) : (
          <ActivityLine userId={other?.id} />
        )}
      </span>
      {unread && <CountPill count={c.unreadCount} />}
    </button>
  );
}

const TABS = ["chats", "friends", "requests"] as const;

export function HomeSidebar({ onNew }: { onNew: (kind: NewConversation) => void }) {
  const { ws, user: me, status } = useConnection();
  const { conversations, selected, select } = useChat();
  const { view, homeTab, setHomeTab, showChat } = useUi();
  const pending = useFriends((s) => s.list.incoming.length);
  const loading = status === "connecting" && conversations.length === 0;

  return (
    <>
      <div className="px-2 pt-1">
        <div
          role="tablist"
          aria-label="Home"
          className="workspace-tabs flex items-center gap-0.5 rounded-lg bg-surface-1/80 p-0.5 ring-1 ring-white/[0.05] ring-inset"
        >
          {TABS.map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={homeTab === t}
              onClick={() => setHomeTab(t)}
              className={cn(
                "flex h-7 flex-auto items-center justify-center gap-1.5 rounded-md px-1 text-xs font-medium capitalize transition-colors",
                homeTab === t
                  ? "bg-surface-2 text-foreground ring-1 ring-white/[0.07] ring-inset"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t}
              {t === "requests" && pending > 0 && (
                <span className="grid h-4 min-w-4 place-items-center rounded-full bg-brand/20 px-1 text-[10px] leading-none font-semibold text-brand-text tabular-nums">
                  {pending}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {homeTab === "friends" && <FriendsTab />}
        {homeTab === "requests" && <RequestsTab />}
        {homeTab === "chats" && (
          <>
            <SectionLabel
              action={
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label="New message or group"
                      title="New message or group"
                      className="rounded p-0.5 hover:text-foreground"
                    >
                      <Plus className="size-3.5" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-44">
                    <DropdownMenuItem onSelect={() => onNew("dm")}>
                      <MessageSquarePlus /> New message
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => onNew("group")}>
                      <Users /> Create group
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              }
            >
              Messages
            </SectionLabel>

            {loading &&
              Array.from({ length: 5 }, (_, i) => (
                <div key={i} className="flex items-center gap-2.5 px-2 py-1.5">
                  <span className="size-8 animate-pulse rounded-full bg-surface-2" />
                  <span className="h-3 flex-1 animate-pulse rounded bg-surface-2" />
                </div>
              ))}

            <ul className="space-y-0.5">
              {conversations.map((c) => (
                <li key={c.id.toString()}>
                  <DmRow
                    c={c}
                    myId={me?.id}
                    active={view === "chat" && c.id === selected}
                    onOpen={() => {
                      showChat();
                      if (ws) void select(ws, c.id);
                    }}
                  />
                </li>
              ))}
            </ul>

            {!loading && conversations.length === 0 && (
              <div className="px-2 py-8 text-center text-sm text-muted-foreground">
                <p>No chats yet. Add a friend to start talking.</p>
                <button
                  type="button"
                  onClick={() => setHomeTab("friends")}
                  className="mt-3 h-8 rounded-lg bg-brand-fill px-3 text-xs font-semibold text-on-brand"
                >
                  Add a friend
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}
