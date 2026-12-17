import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { Ban, Hash, Users } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useState } from "react";

import { Button, ErrorText } from "@/components/form";
import { cn } from "@/lib/utils";

import { forgetServer, isServerUnavailable } from "../../api/server-access";
import { joinServer, listServerMembers } from "../../api/servers";
import { readWorkspaceSearch } from "../../schemas/workspace";
import { useAuth } from "../../stores/auth";
import { useUi } from "../../stores/ui";
import { PeoplePanel } from "../people/PeoplePanel";
import { ChannelChat } from "./ChannelChat";
import { BanMemberDialog } from "./ServerDialogs";
import { type ServerSummary, useMyServers, useServerChannels } from "./useMyServers";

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
          : [...(current ?? []), { ...server, is_owner: false }],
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
            <Hash className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[15px] leading-tight font-semibold">
              {selected?.name ?? "…"}
            </h1>
            {server && <p className="truncate text-xs text-muted-foreground">{server.name}</p>}
          </div>
          <button
            type="button"
            aria-label={membersOpen ? "Hide members" : "Show members"}
            title={membersOpen ? "Hide members" : "Show members"}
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
          </button>
        </header>
        {selected && !channels.isError ? (
          <ChannelChat
            key={selected.id}
            channelId={selected.id}
            serverId={serverId}
            name={selected.name}
            onUnavailable={loseAccess}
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
        <ServerMemberList
          serverId={serverId}
          isOwner={server?.is_owner ?? false}
          onUnavailable={loseAccess}
        />
      )}
    </section>
  );
}

function ServerMemberList({
  serverId,
  isOwner,
  onUnavailable,
}: {
  serverId: string;
  isOwner: boolean;
  onUnavailable: () => void;
}) {
  const userId = useAuth((state) => state.user?.id);
  const [banning, setBanning] = useState<{ id: string; name: string } | null>(null);
  const members = useInfiniteQuery({
    queryKey: ["server-members", userId, serverId],
    queryFn: ({ pageParam }) => listServerMembers(serverId, pageParam),
    initialPageParam: "0",
    getNextPageParam: (page) => page.next_after_id ?? undefined,
    retry: false,
  });
  useEffect(() => {
    if (isServerUnavailable(members.error)) onUnavailable();
  }, [members.error, onUnavailable]);
  const list = members.data?.pages.flatMap((page) => page.members) ?? [];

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
        people={list.map((m) => ({ id: m.id, name: m.name, owner: m.is_owner }))}
        rowExtra={(p) =>
          isOwner && !p.owner ? (
            <button
              type="button"
              aria-label={`Ban ${p.name}`}
              title="Ban"
              onClick={() => setBanning({ id: p.id, name: p.name })}
              className="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground opacity-0 group-hover/person:opacity-100 hover:bg-destructive/15 hover:text-destructive focus-visible:opacity-100"
            >
              <Ban className="size-3.5" />
            </button>
          ) : null
        }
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
      {banning && (
        <BanMemberDialog
          serverId={serverId}
          member={banning}
          onUnavailable={onUnavailable}
          onClose={() => setBanning(null)}
        />
      )}
    </>
  );
}
