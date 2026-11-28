import { useSearch } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { AudioSettings } from "@/call/AudioSettings";
import { IncomingCall, RemoteScreen } from "@/call/CallBar";
import { ControlBanner } from "@/call/SharePlay";
import { ProfilePanel } from "@/components/ProfilePanel";
import { useFriendActivityWatch } from "@/features/activity/activity";
import { ChatPane } from "@/features/chat/ChatPane";
import { ProfileCardHost } from "@/features/profile/ProfileCard";
import { ServerSidebar } from "@/features/servers/ServerSidebar";
import { ServerPanel } from "@/features/servers/ServerView";
import {
  useKnownUsers,
  useNameFor,
  useOwnPresence,
  useRealtime,
} from "@/features/session/useRealtime";
import { ConnectionBanner } from "@/features/shell/ConnectionBanner";
import { HomeSidebar } from "@/features/shell/HomeSidebar";
import { JumpPalette } from "@/features/shell/JumpPalette";
import { ServerRail } from "@/features/shell/ServerRail";
import { TopBar } from "@/features/shell/TopBar";
import { UserBar } from "@/features/shell/UserBar";
import { Welcome } from "@/features/shell/Welcome";
import {
  type NewConversation,
  NewConversationDialog,
} from "@/features/sidebar/NewConversationDialogs";
import { cn } from "@/lib/utils";
import { readWorkspaceSearch } from "@/schemas/workspace";
import { useCalls } from "@/stores/calls";
import { useChat } from "@/stores/chat";
import { useConnection } from "@/stores/connection";
import { useUi } from "@/stores/ui";

export function HomePage() {
  const { server, channel, invite } = useSearch({
    from: "__root__",
    select: readWorkspaceSearch,
  });
  useRealtime();
  useKnownUsers();
  useOwnPresence();
  useFriendActivityWatch();
  const { ws, user: me } = useConnection();
  const view = useUi((s) => s.view);
  const nameFor = useNameFor();
  const [editingProfile, setEditingProfile] = useState(false);
  const [editingAudio, setEditingAudio] = useState(false);
  const [creating, setCreating] = useState<NewConversation | null>(null);
  const [nav, setNav] = useState(false);
  const [palette, setPalette] = useState(false);
  const selected = useChat((s) => s.selected);
  const call = useCalls((s) => s.call);
  const callTarget = !server && !invite && view === "chat" && ws ? selected : null;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((open) => !open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div className="flex h-full flex-col bg-ink text-foreground">
      <a
        href="#chat"
        className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-brand-fill focus:p-2 focus:text-white"
      >
        Skip to chat
      </a>
      <RemoteScreen ws={ws} nameFor={(id) => nameFor(id)} />
      <IncomingCall ws={ws} callerName={(id) => nameFor(id)} />
      <ControlBanner ws={ws} nameFor={(id) => nameFor(id)} />
      {editingProfile && me && (
        <ProfilePanel
          myId={me.id.toString()}
          onClose={() => setEditingProfile(false)}
          onAudio={() => {
            setEditingProfile(false);
            setEditingAudio(true);
          }}
        />
      )}
      <ProfileCardHost />
      {editingAudio && <AudioSettings onClose={() => setEditingAudio(false)} />}
      {creating && <NewConversationDialog kind={creating} onClose={() => setCreating(null)} />}

      <ConnectionBanner />
      <TopBar navOpen={nav} onToggleNav={() => setNav(!nav)} onSearch={() => setPalette(true)} />
      <JumpPalette
        open={palette}
        onOpenChange={setPalette}
        onCall={callTarget !== null && ws ? () => void call(ws, callTarget) : undefined}
        onCreateGroup={() => setCreating("group")}
        onSettings={() => setEditingProfile(true)}
      />

      <div className="relative flex min-h-0 flex-1">
        <ServerRail onCreateGroup={() => setCreating("group")} />
        <aside
          aria-label="Chats"
          className={cn(
            "flex w-[248px] shrink-0 flex-col bg-ink max-md:absolute max-md:inset-y-0 max-md:left-[60px] max-md:z-40 max-md:shadow-2xl",
            !nav && "max-md:hidden",
          )}
        >
          {server ? (
            <ServerSidebar key={server} serverId={server} channelId={channel} />
          ) : (
            <HomeSidebar onNew={setCreating} />
          )}
          <div className="mx-2 mb-2 overflow-hidden rounded-xl bg-surface-1 ring-1 ring-white/[0.06] ring-inset">
            <UserBar onEditProfile={() => setEditingProfile(true)} />
          </div>
        </aside>
        <main
          id="chat"
          tabIndex={-1}
          className="relative mr-2 mb-2 flex min-w-0 flex-1 overflow-hidden rounded-xl border border-white/[0.06] bg-background shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] outline-none max-md:ml-0"
        >
          {(server ?? invite) ? (
            <ServerPanel />
          ) : view === "chat" && selected !== null ? (
            <ChatPane />
          ) : (
            <Welcome onOpenNav={() => setNav(true)} />
          )}
        </main>
      </div>
    </div>
  );
}
