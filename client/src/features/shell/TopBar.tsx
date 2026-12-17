import { useSearch } from "@tanstack/react-router";
import { Menu, Search } from "lucide-react";

import { RiftnetMark } from "@/components/brand/RiftnetMark";
import { useMyServers, useServerChannels } from "@/features/servers/useMyServers";
import { useNameFor } from "@/features/session/useRealtime";
import { otherMember } from "@/features/sidebar/conversation";
import { readWorkspaceSearch } from "@/schemas/workspace";
import { isGroup, useChat } from "@/stores/chat";
import { useConnection } from "@/stores/connection";
import { useUi } from "@/stores/ui";

import { TopBarStatus } from "./TopBarStatus";

function Crumb({ place, here }: { place: string; here: string }) {
  return (
    <span className="truncate text-muted-foreground">
      {place}
      <span className="px-1.5 text-surface-4">/</span>
      <span className="font-medium text-foreground">{here}</span>
    </span>
  );
}

function ServerCrumb({ serverId, channelId }: { serverId: string; channelId?: string }) {
  const server = useMyServers().data?.find((s) => s.id === serverId);
  const { channels } = useServerChannels(serverId);
  const channel = channels.data?.find((c) => c.id === channelId) ?? channels.data?.[0];
  return <Crumb place={server?.name ?? "Server"} here={channel ? `# ${channel.name}` : ""} />;
}

function HomeCrumb() {
  const view = useUi((s) => s.view);
  const me = useConnection((s) => s.user);
  const nameFor = useNameFor();
  const c = useChat((s) => s.conversations.find((x) => x.id === s.selected));
  const here =
    view !== "chat" || !c ? "Welcome" : isGroup(c) ? c.name : nameFor(otherMember(c, me?.id)?.id);
  return <Crumb place="Home" here={here} />;
}

export function TopBar({
  navOpen,
  onToggleNav,
  onSearch,
}: {
  navOpen: boolean;
  onToggleNav: () => void;
  onSearch: () => void;
}) {
  const { server, channel } = useSearch({ from: "__root__", select: readWorkspaceSearch });
  return (
    <header className="workspace-topbar flex h-12 shrink-0 items-center gap-1.5 px-2 sm:gap-2 sm:px-3 md:grid md:grid-cols-[minmax(0,1fr)_minmax(120px,300px)_auto] md:gap-4 xl:grid-cols-[1fr_minmax(0,440px)_1fr]">
      <div className="flex min-w-0 flex-1 items-center gap-2.5 text-sm">
        <button
          type="button"
          aria-label="Toggle sidebar"
          aria-expanded={navOpen}
          aria-controls="workspace-navigation"
          onClick={onToggleNav}
          className="grid size-7 shrink-0 place-items-center rounded-lg hover:bg-surface-2 md:hidden"
        >
          <Menu className="size-4" />
        </button>
        <RiftnetMark className="hidden size-5 shrink-0 min-[360px]:block" />
        {server ? <ServerCrumb serverId={server} channelId={channel} /> : <HomeCrumb />}
      </div>
      <button
        type="button"
        aria-label="Jump to a chat, channel or person"
        title="Jump to a chat, channel or person"
        onClick={onSearch}
        className="grid size-7 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-surface-2 hover:text-foreground md:hidden"
      >
        <Search className="size-4" />
      </button>
      <button
        type="button"
        onClick={onSearch}
        className="flex h-7 items-center max-md:hidden gap-2 rounded-lg border border-white/[0.06] bg-surface-1 px-3 text-xs text-muted-foreground transition-colors hover:border-white/10 hover:text-foreground"
      >
        <Search className="size-3.5" />
        <span className="min-w-0 flex-1 truncate text-left">Jump to a chat, channel or person</span>
        <kbd className="shrink-0 rounded bg-surface-3 px-1.5 text-[10px] whitespace-nowrap">
          Ctrl K
        </kbd>
      </button>
      <TopBarStatus />
    </header>
  );
}
