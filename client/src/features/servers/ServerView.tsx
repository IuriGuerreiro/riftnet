import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { Ban, EllipsisVertical, Hash, Lock, UserMinus, Users } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useState } from "react";

import { Button, ErrorText } from "@/components/form";
import { IconButton } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

import { forgetServer, isServerUnavailable } from "../../api/server-access";
import { useServerRoles } from "../../api/server-roles";
import {
  channelCanPost,
  channelIsPrivate,
  joinServer,
  type ServerMember,
  type ServerSummary,
  useServerMembers,
} from "../../api/servers";
import { readWorkspaceSearch } from "../../schemas/workspace";
import { useAuth } from "../../stores/auth";
import { useUi } from "../../stores/ui";
import { PeoplePanel } from "../people/PeoplePanel";
import { ChannelChat } from "./ChannelChat";
import { can, heldRoles, memberColor, memberLook, outranks } from "./permissions";
import { RemoveMemberDialog } from "./ServerDialogs";
import { sidebarPrefs } from "./sidebarPrefs";
import { useMyServers, useServerChannels } from "./useMyServers";

export function ServerPanel() {
  const { server, invite } = useSearch({ from: "__root__", select: readWorkspaceSearch });
  if (invite) return <JoinInvite key={invite} token={invite} />;
  return server ? <ServerWorkspace key={server} serverId={server} /> : null;
}

function CenteredCard({ children }: { children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-1 items-center justify-center p-6">
      <div className="w-full max-w-sm space-y-4 rounded-panel bg-surface-1 p-6 text-center shadow-lg">
        {children}
      </div>
    </section>
  );
}

function JoinInvite({ token }: { token: string }) {
  const navigate = useNavigate({ from: "/" });
  const queryClient = useQueryClient();
  const userId = useAuth((state) => state.user?.id);
  const join = useMutation({
    mutationFn: () => joinServer(token),
    onSuccess: (server) => {
      queryClient.setQueryData<ServerSummary[]>(["servers", userId], (current) =>
        current?.some((item) => item.id === server.id)
          ? current
          : [...(current ?? []), { ...server, is_owner: false, permissions: [], rank: 0 }],
      );
      void queryClient.invalidateQueries({ queryKey: ["servers", userId] });
      queryClient.setQueryData(["server-access", userId, server.id], true);
      void navigate({ search: { server: server.id }, replace: true });
    },
  });
  return (
    <CenteredCard>
      <h1 className="text-xl font-bold text-fg">You've been invited to a server</h1>
      <p className="text-sm text-fg-muted">Join to start chatting in its channels.</p>
      <ErrorText error={join.error} />
      <div className="flex flex-col gap-2">
        <Button className="w-full" disabled={join.isPending} onClick={() => join.mutate()}>
          {join.isPending ? "Joining…" : "Accept invite"}
        </Button>
        <Button
          variant="ghost"
          className="w-full"
          disabled={join.isPending}
          onClick={() => void navigate({ search: {}, replace: true })}
        >
          No thanks
        </Button>
      </div>
    </CenteredCard>
  );
}

function ServerWorkspace({ serverId }: { serverId: string }) {
  const { channel } = useSearch({ from: "__root__", select: readWorkspaceSearch });
  const navigate = useNavigate({ from: "/" });
  const servers = useMyServers();
  const server = servers.data?.find((item) => item.id === serverId);
  const userId = useAuth((state) => state.user?.id);
  const queryClient = useQueryClient();
  const { membersOpen, toggleMembers } = useUi();
  const { access, channels } = useServerChannels(serverId);
  const selected = channels.data?.find((item) => item.id === channel) ?? channels.data?.[0];
  const loseAccess = useCallback(
    () => forgetServer(queryClient, userId, serverId),
    [queryClient, userId, serverId],
  );
  const selectedId = selected?.id;
  useEffect(() => {
    if (selectedId && channels.isSuccess && !channels.isFetching)
      sidebarPrefs(userId, serverId).remember(selectedId);
  }, [userId, serverId, selectedId, channels.isSuccess, channels.isFetching]);
  const lostChannel =
    channel !== undefined && channel !== selectedId && channels.isSuccess && !channels.isFetching;
  useEffect(() => {
    if (lostChannel)
      void navigate({ search: { server: serverId, channel: selectedId }, replace: true });
  }, [lostChannel, selectedId, serverId, navigate]);
  const { refetch: refetchChannels } = channels;
  const refreshChannels = useCallback(() => void refetchChannels(), [refetchChannels]);
  const unavailable = !access.data || isServerUnavailable(channels.error);
  useEffect(() => {
    if (isServerUnavailable(channels.error)) loseAccess();
  }, [channels.error, loseAccess]);

  if (unavailable) {
    return (
      <CenteredCard>
        <p role="status" className="text-fg">
          This server is no longer available.
        </p>
        <Button className="w-full" onClick={() => void navigate({ search: {}, replace: true })}>
          Back to direct messages
        </Button>
      </CenteredCard>
    );
  }

  return (
    <section className="flex min-w-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border px-4">
          <span className="grid size-7 shrink-0 place-items-center rounded-[30%] bg-surface-2 ring-1 ring-white/[0.06] ring-inset">
            {channelIsPrivate(selected, serverId) ? (
              <Lock aria-label="Private channel" className="size-4" />
            ) : (
              <Hash className="size-4" />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[15px] leading-tight font-semibold">
              {selected?.name ?? "…"}
            </h1>
            {server && <p className="truncate text-xs text-muted-foreground">{server.name}</p>}
          </div>
          <IconButton
            label={membersOpen ? "Hide members" : "Show members"}
            aria-pressed={membersOpen}
            onClick={toggleMembers}
            className={cn(
              "grid size-8 place-items-center rounded-md transition-colors max-lg:hidden",
              membersOpen
                ? "bg-accent text-foreground"
                : "text-muted-foreground hover:bg-accent hover:text-foreground",
            )}
          >
            <Users className="size-[18px]" />
          </IconButton>
        </header>
        {selected && !channels.isError ? (
          <ChannelChat
            key={selected.id}
            channelId={selected.id}
            serverId={serverId}
            name={selected.name}
            canPost={channelCanPost(selected)}
            onUnavailable={loseAccess}
            onChannelUnavailable={refreshChannels}
          />
        ) : (
          <div className="m-auto p-4 text-center text-sm text-fg-subtle">
            {channels.isPending && "Loading channels…"}
            {channels.isError && (
              <button type="button" onClick={() => void channels.refetch()}>
                Couldn't load channels. Retry
              </button>
            )}
            {channels.isSuccess && "No text channels yet."}
          </div>
        )}
      </div>
      {membersOpen && channels.isSuccess && (
        <ServerMemberList serverId={serverId} server={server} onUnavailable={loseAccess} />
      )}
    </section>
  );
}

function ServerMemberList({
  serverId,
  server,
  onUnavailable,
}: {
  serverId: string;
  server: ServerSummary | undefined;
  onUnavailable: () => void;
}) {
  const [removing, setRemoving] = useState<{ member: ServerMember; action: "kick" | "ban" }>();
  const roles = useServerRoles(serverId).data;
  const members = useServerMembers(serverId, "members");
  useEffect(() => {
    if (isServerUnavailable(members.error)) onUnavailable();
  }, [members.error, onUnavailable]);

  if (members.isPending || members.isError)
    return (
      <aside
        aria-label="Members"
        className="w-[260px] shrink-0 space-y-3 border-l border-border bg-surface-1 px-4 py-4 max-lg:hidden"
      >
        {members.isPending ? (
          <>
            <div className="h-8 animate-pulse rounded-lg bg-surface-2" />
            <div className="h-8 w-4/5 animate-pulse rounded-lg bg-surface-2" />
          </>
        ) : (
          <>
            <ErrorText error={members.error} />
            <Button variant="ghost" onClick={() => void members.refetch()}>
              Retry
            </Button>
          </>
        )}
      </aside>
    );

  return (
    <>
      <PeoplePanel
        people={members.data.map((m) => ({
          id: m.id,
          name: m.name,
          owner: m.is_owner,
          role: m.is_owner
            ? { name: "Owner", position: Number.MAX_SAFE_INTEGER }
            : (heldRoles(m, roles ?? [])[0] ?? { name: "Members", position: 0 }),
          color: memberColor(m, roles ?? []),
          ...memberLook(m),
        }))}
        rowExtra={(p) => {
          const member = members.data.find((m) => m.id === p.id);
          if (!member || !outranks(server, member, roles)) return null;
          const kick = can(server, "kick");
          const ban = can(server, "ban");
          if (!kick && !ban) return null;
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <IconButton
                  label={`Manage ${p.name}`}
                  className="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground opacity-0 group-hover/person:opacity-100 hover:text-foreground focus-visible:opacity-100 data-[state=open]:opacity-100"
                >
                  <EllipsisVertical className="size-3.5" />
                </IconButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {kick && (
                  <DropdownMenuItem
                    variant="destructive"
                    onSelect={() => setRemoving({ member, action: "kick" })}
                  >
                    <UserMinus /> Kick
                  </DropdownMenuItem>
                )}
                {ban && (
                  <DropdownMenuItem
                    variant="destructive"
                    onSelect={() => setRemoving({ member, action: "ban" })}
                  >
                    <Ban /> Ban
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          );
        }}
        footer={
          members.hasNextPage && (
            <button
              type="button"
              disabled={members.isFetching}
              onClick={() => void members.fetchNextPage()}
              className="mt-2 h-8 w-full rounded-lg text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              Load more
            </button>
          )
        }
      />
      {removing && (
        <RemoveMemberDialog
          serverId={serverId}
          {...removing}
          onClose={() => setRemoving(undefined)}
        />
      )}
    </>
  );
}
