import { useQueryClient } from "@tanstack/react-query";
import { ChevronDown, FolderPlus, LogOut, Plus, Settings, UserPen, UserPlus } from "lucide-react";
import { useState } from "react";

import { useServerImage } from "@/api/server-images";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

import { forgetServer } from "../../api/server-access";
import { type ServerChannel } from "../../api/servers";
import { useAuth } from "../../stores/auth";
import { ChannelDialog } from "./ChannelDialog";
import { CategoryDialog, ChannelList } from "./ChannelList";
import { can } from "./permissions";
import { InviteDialog, LeaveServerDialog, NicknameDialog } from "./ServerDialogs";
import { ServerSettings } from "./ServerSettings";
import { settingsTabs } from "./settingsTabs";
import { useMyServers, useServerChannels } from "./useMyServers";

type Dialog =
  | { kind: "invite" }
  | { kind: "settings" }
  | { kind: "leave" }
  | { kind: "nickname" }
  | { kind: "category" }
  | { kind: "channel"; channel?: ServerChannel; category?: string };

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

  const { channels } = useServerChannels(serverId);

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
          {manageChannels && (
            <DropdownMenuItem onSelect={() => setDialog({ kind: "category" })}>
              <FolderPlus />
              Create category
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={() => setDialog({ kind: "nickname" })}>
            <UserPen /> Change nickname
          </DropdownMenuItem>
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
        {channels.data && (
          <ChannelList
            serverId={serverId}
            channels={channels.data}
            selected={selected?.id}
            manage={manageChannels}
            onEdit={(channel) => setDialog({ kind: "channel", channel })}
            onCreate={(category) => setDialog({ kind: "channel", category })}
          />
        )}
      </nav>

      {dialog?.kind === "category" && (
        <CategoryDialog serverId={serverId} action={{ kind: "create" }} close={close} />
      )}
      {dialog?.kind === "invite" && server && <InviteDialog server={server} onClose={close} />}
      {dialog?.kind === "nickname" && server && <NicknameDialog server={server} onClose={close} />}
      {dialog?.kind === "settings" && server && <ServerSettings server={server} onClose={close} />}
      {dialog?.kind === "channel" && (
        <ChannelDialog
          categoryId={dialog.category}
          serverId={serverId}
          channel={dialog.channel}
          onClose={close}
        />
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
