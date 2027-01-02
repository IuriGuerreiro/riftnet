import { useNavigate, useSearch } from "@tanstack/react-router";
import { Plus, Users } from "lucide-react";
import { type ReactNode, useState } from "react";

import { useUnreadChannels, useUnreadUpdates } from "@/api/server-unread";
import { RiftnetMark } from "@/components/brand/RiftnetMark";
import { ServerIcon } from "@/components/ServerIcon";
import { IconButton } from "@/components/ui/button";
import { CreateServerDialog } from "@/features/servers/ServerDialogs";
import { sidebarPrefs } from "@/features/servers/sidebarPrefs";
import { useMyServers } from "@/features/servers/useMyServers";
import { cn } from "@/lib/utils";
import { readWorkspaceSearch } from "@/schemas/workspace";
import { useAuth } from "@/stores/auth";
import { useChat } from "@/stores/chat";
import { useFriends } from "@/stores/friends";
import { useUi } from "@/stores/ui";

function RailTile({
  label,
  active,
  dot,
  count,
  onClick,
  children,
}: {
  label: string;
  active: boolean;
  dot?: boolean;
  count?: number;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <div className="group/tile relative flex w-full justify-center">
      <IconButton
        label={count ? `${label}, ${count} unread` : label}
        title={label}
        aria-current={active ? "page" : undefined}
        onClick={onClick}
        className={cn(
          "relative rounded-[28%] outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-ink",
          active && "ring-[1.5px] ring-brand ring-offset-2 ring-offset-ink",
        )}
      >
        <span
          className={cn(
            "block transition-[opacity,filter] duration-150",
            !active &&
              "opacity-75 saturate-[.8] group-hover/tile:opacity-100 group-hover/tile:saturate-100",
          )}
        >
          {children}
        </span>
        {dot && !count && (
          <span
            aria-hidden
            className="absolute -left-2 top-4 size-1.5 rounded-full bg-brand-text"
          />
        )}
        {count ? (
          <span className="absolute -top-1 -right-1 grid h-[17px] min-w-[17px] place-items-center rounded-full bg-danger-fill px-1 text-[10px] leading-none font-bold text-white tabular-nums ring-2 ring-ink">
            {count > 99 ? "99+" : count}
          </span>
        ) : null}
      </IconButton>
    </div>
  );
}

const railButton =
  "grid size-10 place-items-center rounded-[35%] bg-surface-1 text-muted-foreground ring-1 ring-white/[0.06] transition-all ring-inset hover:rounded-[28%] hover:bg-surface-2 hover:text-foreground";

export function ServerRail({ onCreateGroup }: { onCreateGroup: () => void }) {
  const { server } = useSearch({ from: "__root__", select: readWorkspaceSearch });
  const navigate = useNavigate({ from: "/" });
  const setCallView = useUi((s) => s.setCallView);
  const servers = useMyServers();
  const userId = useAuth((s) => s.user?.id);
  const [creating, setCreating] = useState(false);
  const unread = useChat((s) =>
    s.conversations.reduce((n, c) => n + (c.unreadCount > 0 ? 1 : 0), 0),
  );
  const pending = useFriends((s) => s.list.incoming.length);
  useUnreadUpdates();
  const activity = useUnreadChannels();
  const home = !server;

  return (
    <nav
      aria-label="Servers"
      className="flex w-[60px] shrink-0 flex-col items-center gap-3 overflow-y-auto pt-1 pb-3"
    >
      <RailTile
        label="Home"
        active={home}
        count={unread + pending}
        onClick={() => {
          setCallView("minimized");
          void navigate({ search: {} });
        }}
      >
        <span
          className={cn(
            "grid size-10 place-items-center rounded-xl transition-colors",
            home ? "bg-brand/20" : "bg-surface-2",
          )}
        >
          <RiftnetMark className="size-6" />
        </span>
      </RailTile>
      <span className="h-px w-6 shrink-0 bg-surface-3" />

      {servers.data?.map((item) => {
        const updates = activity.filter((a) => a.server_id === item.id);
        const active = item.id === server;
        return (
          <RailTile
            key={item.id}
            dot={updates.length > 0}
            count={updates.reduce((n, a) => n + a.mentions, 0)}
            label={item.name}
            active={active}
            onClick={() =>
              void navigate({
                search: { server: item.id, channel: sidebarPrefs(userId, item.id).lastChannel() },
              })
            }
          >
            <ServerIcon hash={item.icon_hash} id={item.id} name={item.name} active={active} />
          </RailTile>
        );
      })}
      {servers.isError && (
        <button
          type="button"
          className="px-1 text-center text-[11px] text-destructive hover:underline"
          onClick={() => void servers.refetch()}
        >
          Retry
        </button>
      )}

      <div className="mt-auto flex flex-col items-center gap-2 pt-3">
        <IconButton
          label="Create a server"
          onClick={() => setCreating(true)}
          className={railButton}
        >
          <Plus className="size-4" />
        </IconButton>
        <IconButton
          label="Create group DM"
          onClick={() => {
            void navigate({ search: {} });
            onCreateGroup();
          }}
          className={railButton}
        >
          <Users className="size-4" />
        </IconButton>
      </div>
      {creating && <CreateServerDialog onClose={() => setCreating(false)} />}
    </nav>
  );
}
