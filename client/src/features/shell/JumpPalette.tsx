import { useQueries } from "@tanstack/react-query";
import { Hash, MessageSquarePlus, Phone, Settings, Users } from "lucide-react";

import { listServerChannels } from "@/api/servers";
import { Avatar } from "@/components/Avatar";
import { AvatarWithStatus } from "@/components/AvatarWithStatus";
import { ServerIcon } from "@/components/ServerIcon";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command";
import { useMyServers } from "@/features/servers/useMyServers";
import { useNameFor } from "@/features/session/useRealtime";
import { otherMember } from "@/features/sidebar/conversation";
import { useAuth } from "@/stores/auth";
import { isGroup, useChat } from "@/stores/chat";
import { useConnection } from "@/stores/connection";
import { useFriends } from "@/stores/friends";

import { useOpenPlace } from "./useOpen";

export function JumpPalette({
  open,
  onOpenChange,
  onCall,
  onCreateGroup,
  onSettings,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCall?: () => void;
  onCreateGroup: () => void;
  onSettings: () => void;
}) {
  const me = useConnection((s) => s.user);
  const userId = useAuth((s) => s.user?.id);
  const conversations = useChat((s) => s.conversations);
  const friends = useFriends((s) => s.list.friends);
  const servers = useMyServers().data ?? [];
  const channels = useQueries({
    queries: servers.map((s) => ({
      queryKey: ["server-channels", userId, s.id],
      queryFn: () => listServerChannels(s.id),
      enabled: open,
      retry: false,
    })),
  });
  const nameFor = useNameFor();
  const go = useOpenPlace();
  const run = (action: () => void) => {
    onOpenChange(false);
    action();
  };

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Jump to"
      description="Find a chat, channel, person or action"
    >
      <CommandInput placeholder="Jump to a chat, channel or person…" />
      <CommandList>
        <CommandEmpty>Nothing found.</CommandEmpty>
        {conversations.length > 0 && (
          <CommandGroup heading="Chats">
            {conversations.map((c) => {
              const other = otherMember(c, me?.id);
              const title = isGroup(c) ? c.name : nameFor(other?.id);
              return (
                <CommandItem
                  key={c.id.toString()}
                  value={`${title} chat-${c.id}`}
                  onSelect={() => run(() => go.conversation(c.id))}
                >
                  {isGroup(c) ? <Users /> : <Avatar userId={other?.id} size="xs" />}
                  <span className="truncate">{title}</span>
                  {c.unreadCount > 0 && <CommandShortcut>{c.unreadCount} new</CommandShortcut>}
                </CommandItem>
              );
            })}
          </CommandGroup>
        )}
        {servers.length > 0 && (
          <>
            {conversations.length > 0 && <CommandSeparator />}
            <CommandGroup heading="Channels">
              {servers.flatMap((s, i) =>
                (channels[i]?.data ?? []).map((ch) => (
                  <CommandItem
                    key={ch.id}
                    value={`${ch.name} ${s.name} channel-${ch.id}`}
                    onSelect={() => run(() => go.channel(s.id, ch.id))}
                  >
                    <ServerIcon hash={s.icon_hash} id={s.id} name={s.name} size={20} />
                    <Hash />
                    <span className="truncate">{ch.name}</span>
                    <CommandShortcut>{s.name}</CommandShortcut>
                  </CommandItem>
                )),
              )}
            </CommandGroup>
          </>
        )}
        {friends.length > 0 && (
          <>
            {(conversations.length > 0 || servers.length > 0) && <CommandSeparator />}
            <CommandGroup heading="People">
              {friends.map(({ user }) => {
                const username = user.username;
                if (!username) return null;
                return (
                  <CommandItem
                    key={user.id}
                    value={`${user.display_name ?? ""} ${username} person-${user.id}`}
                    onSelect={() => run(() => go.dm(username))}
                  >
                    <AvatarWithStatus userId={user.id} size="xs" ringClass="border-popover" />
                    <span className="truncate">{user.display_name ?? username}</span>
                    <CommandShortcut>@{username}</CommandShortcut>
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </>
        )}
        <CommandSeparator />
        <CommandGroup heading="Actions">
          <CommandItem disabled={!onCall} onSelect={() => run(() => onCall?.())}>
            <Phone /> Start a call
          </CommandItem>
          <CommandItem onSelect={() => run(onCreateGroup)}>
            <MessageSquarePlus /> Create a group
          </CommandItem>
          <CommandItem onSelect={() => run(go.friends)}>
            <Users /> Friends
          </CommandItem>
          <CommandItem onSelect={() => run(onSettings)}>
            <Settings /> Settings
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
