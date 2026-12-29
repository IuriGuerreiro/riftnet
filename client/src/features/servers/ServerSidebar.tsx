import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { ChevronDown, Hash, Lock, LogOut, Plus, Settings, UserPlus } from "lucide-react";
import { useState } from "react";

import { useServerImage } from "@/api/server-images";
import { IconButton } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SectionLabel } from "@/features/shell/parts";
import { cn } from "@/lib/utils";
import { useUi } from "@/stores/ui";

import { forgetServer } from "../../api/server-access";
import { channelIsPrivate, type ServerChannel } from "../../api/servers";
import { useAuth } from "../../stores/auth";
import { ChannelDialog } from "./ChannelDialog";
import { can } from "./permissions";
import { InviteDialog, LeaveServerDialog } from "./ServerDialogs";
import { ServerSettings } from "./ServerSettings";
import { settingsTabs } from "./settingsTabs";
import { useMyServers, useServerChannels } from "./useMyServers";

type Dialog =
  | { kind: "invite" }
  | { kind: "settings" }
  | { kind: "leave" }
  | { kind: "channel"; channel?: ServerChannel };

export function ServerSidebar({
  serverId,
  channelId,
}: {
  serverId: string;
  channelId: string | undefined;
}) {
  const servers = useMyServers();
  const server = servers.data?.find((item) => item.id === serverId);
  const banner = useServerImage(serverId, "banner", server?.banner_hash);
  const setNavOpen = useUi((s) => s.setNavOpen);
  const { channels } = useServerChannels(serverId);
  const navigate = useNavigate({ from: "/" });
  const queryClient = useQueryClient();
  const userId = useAuth((state) => state.user?.id);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const selected = channels.data?.find((c) => c.id === channelId) ?? channels.data?.[0];
  const manageChannels = can(server, "manage_channels");
  const close = () => setDialog(null);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className={cn(
              "relative isolate mx-2 flex shrink-0 items-center gap-2 overflow-hidden rounded-lg px-2 text-left",
              banner.src
                ? "aspect-[5/2] items-end px-3 pb-2.5 text-white hover:brightness-110"
                : "h-11 hover:bg-accent/60",
            )}
          >
            {banner.src && (
              <>
                <img {...banner} alt="" className="absolute inset-0 -z-20 size-full object-cover" />
                <span className="absolute inset-0 -z-10 bg-linear-to-t from-black/90 via-black/25 to-transparent" />
              </>
            )}
            <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">
              {server?.name ?? "Server"}
            </span>
            <ChevronDown className="size-4 my-0.5 opacity-80" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-56">
          {can(server, "invite") && (
            <DropdownMenuItem onSelect={() => setDialog({ kind: "invite" })}>
              <UserPlus /> Invite people
            </DropdownMenuItem>
          )}
          {manageChannels && (
            <DropdownMenuItem onSelect={() => setDialog({ kind: "channel" })}>
              <Plus /> Create channel
            </DropdownMenuItem>
          )}
          {settingsTabs(server).length > 0 && (
            <DropdownMenuItem onSelect={() => setDialog({ kind: "settings" })}>
              <Settings /> Server settings
            </DropdownMenuItem>
          )}
          {!server?.is_owner && (
            <DropdownMenuItem variant="destructive" onSelect={() => setDialog({ kind: "leave" })}>
              <LogOut /> Leave server
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <nav aria-label="Channels" className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        <SectionLabel
          action={
            manageChannels && (
              <IconButton
                label="Create channel"
                onClick={() => setDialog({ kind: "channel" })}
                className="rounded p-0.5 hover:text-foreground"
              >
                <Plus className="size-3.5" />
              </IconButton>
            )
          }
        >
          Text channels
        </SectionLabel>
        {channels.isPending && (
          <div className="space-y-2 px-2 pt-1">
            <div className="h-6 w-3/4 animate-pulse rounded bg-surface-2" />
            <div className="h-6 w-1/2 animate-pulse rounded bg-surface-2" />
          </div>
        )}
        {channels.isError && (
          <button
            type="button"
            className="px-2 text-sm text-destructive hover:underline"
            onClick={() => void channels.refetch()}
          >
            Couldn't load channels. Retry
          </button>
        )}
        <ul className="space-y-0.5">
          {channels.data?.map((channel) => {
            const active = channel.id === selected?.id;
            return (
              <li key={channel.id} className="group/ch relative">
                <button
                  type="button"
                  aria-current={active ? "page" : undefined}
                  onClick={() => {
                    setNavOpen(false);
                    void navigate({ search: { server: serverId, channel: channel.id } });
                  }}
                  className={cn(
                    "flex h-9 w-full items-center gap-2 rounded-lg px-2 text-left text-sm transition-colors",
                    active
                      ? "bg-accent font-semibold text-foreground"
                      : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                  )}
                >
                  {channelIsPrivate(channel, serverId) ? (
                    <Lock aria-label="Private channel" className="size-4 shrink-0 opacity-60" />
                  ) : (
                    <Hash className="size-4 shrink-0 opacity-60" />
                  )}
                  <span className="min-w-0 flex-1 truncate">{channel.name}</span>
                </button>
                {manageChannels && (
                  <IconButton
                    label={`Edit #${channel.name}`}
                    title="Edit channel"
                    onClick={() => setDialog({ kind: "channel", channel })}
                    className="absolute top-1.5 right-1.5 grid size-6 place-items-center rounded-md bg-surface-3 text-muted-foreground opacity-0 group-hover/ch:opacity-100 hover:text-foreground focus-visible:opacity-100"
                  >
                    <Settings className="size-3.5" />
                  </IconButton>
                )}
              </li>
            );
          })}
        </ul>
      </nav>

      {dialog?.kind === "invite" && server && <InviteDialog server={server} onClose={close} />}
      {dialog?.kind === "settings" && server && <ServerSettings server={server} onClose={close} />}
      {dialog?.kind === "channel" && (
        <ChannelDialog serverId={serverId} channel={dialog.channel} onClose={close} />
      )}
      {dialog?.kind === "leave" && server && (
        <LeaveServerDialog
          server={server}
          onUnavailable={() => forgetServer(queryClient, userId, serverId)}
          onClose={close}
        />
      )}
    </>
  );
}
