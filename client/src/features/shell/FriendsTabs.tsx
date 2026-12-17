import { ChevronDown, Inbox, PhoneCall, UserPlus } from "lucide-react";
import { useEffect, useState } from "react";

import type { Friend } from "@/api/types";
import { Avatar } from "@/components/Avatar";
import { AvatarWithStatus } from "@/components/AvatarWithStatus";
import { useAddFriend, useUserSearch } from "@/features/friends/useUserSearch";
import { ActivityLine } from "@/features/profile/ActivityLine";
import { useActivityOf } from "@/features/profile/helpers";
import { cn } from "@/lib/utils";
import { useCalls } from "@/stores/calls";
import { useChat } from "@/stores/chat";
import { useConnection } from "@/stores/connection";
import { useFriends } from "@/stores/friends";
import { PresenceStatus, usePresence } from "@/stores/presence";
import { fromJson, nameOf, useProfiles } from "@/stores/profiles";
import { useSafety } from "@/stores/safety";
import { useUi } from "@/stores/ui";

import { SectionLabel } from "./parts";
import { useOpenPlace } from "./useOpen";

const smallButton =
  "h-7 shrink-0 rounded-md bg-surface-3 px-2.5 text-xs font-medium hover:bg-surface-4";
const primaryButton =
  "h-7 shrink-0 rounded-md bg-brand-fill px-2.5 text-xs font-semibold text-on-brand hover:bg-brand-fill/85";

function useFriendName() {
  const profiles = useProfiles((s) => s.byId);
  return (f: Friend) => nameOf(profiles[f.user.id] ?? fromJson(f.user));
}

function FriendRow({ f, online }: { f: Friend; online: boolean }) {
  const name = useFriendName();
  const go = useOpenPlace();
  const ws = useConnection((s) => s.ws);
  const activity = useActivityOf(f.user.id);
  const call = useCalls((s) => s.current);
  const joinFriend = useCalls((s) => s.joinFriend);
  const showChat = useUi((s) => s.showChat);
  const username = f.user.username;

  const join = async () => {
    if (!ws) return;
    await joinFriend(ws, BigInt(f.user.id));
    const joined = useCalls.getState().current;
    if (joined) {
      await useChat.getState().select(ws, joined.conversationId);
      showChat();
    }
  };

  return (
    <div
      className={cn(
        "group/row mb-1 flex min-h-[44px] items-center gap-2.5 rounded-lg border border-border bg-surface-2 px-2 py-1.5 hover:bg-surface-3 focus-within:border-brand/50",
        !online && "text-muted-foreground",
      )}
    >
      <button
        type="button"
        disabled={!username}
        onClick={() => username && go.dm(username)}
        className="flex min-w-0 flex-1 items-center gap-2.5 rounded-md text-left focus-visible:outline-2 focus-visible:outline-brand"
      >
        <span className={cn(!online && "opacity-60 group-hover/row:opacity-90")}>
          <AvatarWithStatus userId={f.user.id} ringClass="border-ink" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13.5px] font-medium">{name(f)}</span>
          {activity?.label ? (
            <ActivityLine userId={f.user.id} />
          ) : (
            username && (
              <span className="block truncate text-xs text-muted-foreground">@{username}</span>
            )
          )}
        </span>
      </button>
      {activity?.joinable && !call && ws && (
        <button
          type="button"
          aria-label={`Join ${name(f)}'s call`}
          title="Join call"
          onClick={() => void join()}
          className="grid size-7 shrink-0 place-items-center rounded-md text-success hover:bg-success/15"
        >
          <PhoneCall className="size-4" />
        </button>
      )}
    </div>
  );
}

function AddFriendSearch() {
  const list = useFriends((s) => s.list);
  const accept = useFriends((s) => s.accept);
  const [input, setInput] = useState("");
  const { query, valid, ready, search } = useUserSearch(input, true);
  const addFriend = useAddFriend(setInput);
  const results = search.data;
  useEffect(() => {
    if (results?.length) useProfiles.getState().seed(results.map(fromJson));
  }, [results]);

  return (
    <>
      <form
        className="relative mt-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid && !addFriend.isPending) addFriend.mutate({ target: query, input });
        }}
      >
        <UserPlus className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
        <input
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            if (!addFriend.isIdle) addFriend.reset();
          }}
          aria-label="Find people by username"
          placeholder="Find people by username"
          className="h-9 w-full rounded-lg border border-border bg-ink pr-2 pl-8 text-sm outline-none focus-visible:ring-2 focus-visible:ring-brand"
        />
      </form>
      {query && !valid && (
        <p className="px-2 pt-2 text-xs text-destructive">
          Use 1 to 32 letters, numbers, underscores or dots.
        </p>
      )}
      {addFriend.isSuccess && (
        <p role="status" className="px-2 pt-2 text-xs text-success">
          Friend request sent.
        </p>
      )}
      {valid && (!ready || search.isPending) && (
        <p role="status" className="px-2 py-3 text-xs text-muted-foreground">
          Searching…
        </p>
      )}
      {ready && search.isError && (
        <p role="alert" className="px-2 py-3 text-xs text-destructive">
          {search.error.message}
        </p>
      )}
      {ready && search.isSuccess && search.data.length === 0 && (
        <p className="mt-2 rounded-lg border border-dashed border-border px-2 py-3 text-center text-xs text-muted-foreground">
          No matching people.
        </p>
      )}
      {ready &&
        search.data?.map((user) => {
          const target = user.username;
          if (!target) return null;
          const isFriend = list.friends.some((f) => f.user.id === user.id);
          const sent = list.outgoing.some((f) => f.user.id === user.id);
          const incoming = list.incoming.some((f) => f.user.id === user.id);
          return (
            <div
              key={user.id}
              className="mt-1 flex min-h-11 items-center gap-2.5 rounded-lg border border-border bg-surface-2 px-2 text-sm"
            >
              <Avatar userId={user.id} size="xs" />
              <span className="min-w-0 flex-1 truncate">
                {user.display_name ?? target}
                <span className="block truncate text-xs text-muted-foreground">@{target}</span>
              </span>
              {isFriend ? (
                <span className="text-xs text-success">Friend</span>
              ) : sent ? (
                <span className="text-xs text-muted-foreground">Sent</span>
              ) : (
                <button
                  type="button"
                  disabled={addFriend.isPending}
                  onClick={() =>
                    incoming ? void accept(user.id) : addFriend.mutate({ target, input })
                  }
                  className={incoming ? primaryButton : smallButton}
                >
                  {incoming ? "Accept" : "Add"}
                </button>
              )}
            </div>
          );
        })}
    </>
  );
}

export function FriendsTab() {
  const friends = useFriends((s) => s.list.friends);
  const error = useFriends((s) => s.error);
  const statuses = usePresence((s) => s.statuses);
  const name = useFriendName();
  const [onlineOnly, setOnlineOnly] = useState(false);
  const isOnline = (f: Friend) =>
    (statuses[f.user.id] ?? PresenceStatus.OFFLINE) !== PresenceStatus.OFFLINE;
  const shown = friends
    .filter((f) => !onlineOnly || isOnline(f))
    .sort((a, b) => Number(isOnline(b)) - Number(isOnline(a)) || name(a).localeCompare(name(b)));

  return (
    <>
      <AddFriendSearch />
      {error && (
        <p role="alert" className="px-2 pt-2 text-xs text-destructive">
          {error}
        </p>
      )}
      <SectionLabel
        action={
          <button
            type="button"
            aria-pressed={onlineOnly}
            onClick={() => setOnlineOnly(!onlineOnly)}
            className="normal-case hover:text-foreground"
          >
            {onlineOnly ? "Show all" : "Online only"}
          </button>
        }
      >
        {onlineOnly ? "Online" : "All friends"} — {shown.length}
      </SectionLabel>
      {shown.map((f) => (
        <FriendRow key={f.user.id} f={f} online={isOnline(f)} />
      ))}
      {shown.length === 0 && (
        <p className="rounded-xl border border-dashed border-border bg-ink/35 px-3 py-5 text-center text-xs text-muted-foreground">
          {onlineOnly ? "No one's around right now." : "Add someone by username to get started."}
        </p>
      )}
      <BlockedList />
    </>
  );
}

function BlockedList() {
  const blocked = useSafety((s) => s.blocked);
  const unblock = useSafety((s) => s.unblock);
  const profiles = useProfiles((s) => s.byId);
  const [open, setOpen] = useState(false);
  if (blocked.length === 0) return null;

  return (
    <>
      <SectionLabel
        action={
          <button
            type="button"
            aria-expanded={open}
            aria-label={open ? "Hide blocked users" : "Show blocked users"}
            onClick={() => setOpen(!open)}
            className="hover:text-foreground"
          >
            <ChevronDown className={cn("size-3.5 transition-transform", !open && "-rotate-90")} />
          </button>
        }
      >
        Blocked — {blocked.length}
      </SectionLabel>
      {open &&
        blocked.map((b) => (
          <div
            key={b.id}
            className="mt-1 flex min-h-11 items-center gap-2.5 rounded-lg border border-border bg-surface-2 px-2 text-sm"
          >
            <Avatar userId={b.id} size="xs" />
            <span className="min-w-0 flex-1 truncate text-muted-foreground">
              {nameOf(profiles[b.id] ?? fromJson(b))}
            </span>
            <button type="button" onClick={() => void unblock(b.id)} className={smallButton}>
              Unblock
            </button>
          </div>
        ))}
    </>
  );
}

export function RequestsTab() {
  const { list, accept, deleteRequest } = useFriends();
  const name = useFriendName();

  return (
    <>
      {list.incoming.length > 0 && <SectionLabel>Received</SectionLabel>}
      {list.incoming.map((f) => (
        <div key={f.user.id} className="mb-2 rounded-xl border border-border bg-surface-1 p-3">
          <div className="flex items-center gap-2.5">
            <Avatar userId={f.user.id} />
            <p className="min-w-0 text-sm font-medium">
              <span className="block truncate">{name(f)}</span>
              {f.user.username && (
                <span className="block truncate text-xs font-normal text-muted-foreground">
                  @{f.user.username}
                </span>
              )}
            </p>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => void accept(f.user.id)}
              className="h-8 rounded-lg bg-brand-fill text-xs font-semibold text-on-brand hover:bg-brand-fill/85"
            >
              Accept
            </button>
            <button
              type="button"
              onClick={() => void deleteRequest(f.user.id)}
              className="h-8 rounded-lg bg-surface-3 text-xs font-medium hover:bg-surface-4"
            >
              Ignore
            </button>
          </div>
        </div>
      ))}
      {list.outgoing.length > 0 && <SectionLabel>Sent</SectionLabel>}
      {list.outgoing.map((f) => (
        <div
          key={f.user.id}
          className="mt-1 flex min-h-11 items-center gap-2.5 rounded-lg border border-border bg-surface-2 px-2 text-sm"
        >
          <Avatar userId={f.user.id} size="xs" />
          <span className="min-w-0 flex-1 truncate">{name(f)}</span>
          <button
            type="button"
            onClick={() => void deleteRequest(f.user.id)}
            className={smallButton}
          >
            Cancel
          </button>
        </div>
      ))}
      {list.incoming.length + list.outgoing.length === 0 && (
        <div className="mt-3 flex flex-col items-center gap-2 rounded-xl border border-dashed border-border bg-ink/35 px-4 py-8 text-center">
          <Inbox className="size-7 text-brand-text" />
          <p className="text-sm font-medium">No pending requests</p>
        </div>
      )}
    </>
  );
}
