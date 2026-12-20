import { useSearch } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { CallCard, MobileCallBar } from "@/call/CallCard";
import { IncomingCall } from "@/call/CallPrompts";
import { CallStage, StreamPip } from "@/call/CallStage";
import { FirewallHelp, PeerRequest } from "@/call/PeerToPeer";
import { ControlBanner } from "@/call/SharePlay";
import { WatchPlayer } from "@/call/WatchTogether";
import { useFriendActivityWatch } from "@/features/activity/activity";
import { ChatPane } from "@/features/chat/ChatPane";
import { NotificationToasts } from "@/features/notifications/NotificationToasts";
import { useNotifications } from "@/features/notifications/useNotifications";
import { ProfileCardHost } from "@/features/profile/ProfileCard";
import { ReportDialogHost } from "@/features/safety/ReportDialog";
import { ServerSidebar } from "@/features/servers/ServerSidebar";
import { ServerPanel } from "@/features/servers/ServerView";
import {
  useKnownUsers,
  useNameFor,
  useOwnPresence,
  useRealtime,
} from "@/features/session/useRealtime";
import { SettingsScreen, type SettingsTab } from "@/features/settings/SettingsScreen";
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
  useNotifications();
  const ws = useConnection((s) => s.ws);
  const view = useUi((s) => s.view);
  const nameFor = useNameFor();
  const [settings, setSettings] = useState<SettingsTab | null>(null);
  const [creating, setCreating] = useState<NewConversation | null>(null);
  const { navOpen: nav, setNavOpen: setNav, callView, setCallView } = useUi();
  const [palette, setPalette] = useState(false);
  const selected = useChat((s) => s.selected);
  const call = useCalls((s) => s.call);
  const callConversation = useCalls((s) => s.current?.conversationId);
  const showStage =
    callView !== "minimized" &&
    callConversation !== undefined &&
    callConversation === selected &&
    view === "chat" &&
    !server &&
    !invite;
  const split = showStage && callView === "split";
  useEffect(() => {
    if (callConversation === undefined) setCallView("minimized");
  }, [callConversation, setCallView]);
  useEffect(() => {
    if (server || invite) setCallView("minimized");
  }, [server, invite, setCallView]);
  const openVoiceSettings = () => setSettings("Voice and audio");
  const callTarget =
    callConversation === undefined && !server && !invite && view === "chat" && ws ? selected : null;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((open) => !open);
      } else if ((e.ctrlKey || e.metaKey) && e.key === ",") {
        e.preventDefault();
        setSettings((open) => (open ? null : "Profile"));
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
      <div className="fixed top-14 left-1/2 z-50 flex w-96 max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-col items-center gap-3">
        <IncomingCall ws={ws} callerName={(id) => nameFor(id)} />
        <ControlBanner ws={ws} nameFor={(id) => nameFor(id)} />
        <PeerRequest ws={ws} nameFor={(id) => nameFor(id)} />
        <FirewallHelp ws={ws} />
      </div>
      {!showStage && <StreamPip />}
      <WatchPlayer stage={showStage} />
      {settings && (
        <SettingsScreen tab={settings} onTab={setSettings} onClose={() => setSettings(null)} />
      )}
      <ProfileCardHost />
      <NotificationToasts />
      <ReportDialogHost />
      {creating && (
        <NewConversationDialog key={creating} kind={creating} onClose={() => setCreating(null)} />
      )}

      <ConnectionBanner />
      <TopBar navOpen={nav} onToggleNav={() => setNav(!nav)} onSearch={() => setPalette(true)} />
      <JumpPalette
        open={palette}
        onOpenChange={setPalette}
        onCall={
          callTarget !== null && ws
            ? () => {
                void call(ws, callTarget);
                setCallView("split");
              }
            : undefined
        }
        onCreateGroup={() => setCreating("group")}
        onSettings={() => setSettings("Profile")}
      />

      <div className="relative flex min-h-0 flex-1">
        <ServerRail onCreateGroup={() => setCreating("group")} />
        <aside
          aria-label={server ? "Server" : "Chats"}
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
            {!showStage && <CallCard />}
            <UserBar onSettings={setSettings} />
          </div>
        </aside>
        <main
          id="chat"
          tabIndex={-1}
          className={cn(
            "relative mr-2 mb-2 flex min-w-0 flex-1 overflow-hidden rounded-xl border border-white/[0.06] bg-background shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] outline-none",
            split ? "max-[1120px]:flex-col" : "max-md:flex-col",
          )}
        >
          {!showStage && callConversation !== undefined && <MobileCallBar />}
          {showStage && <CallStage onVoiceSettings={openVoiceSettings} />}
          {(server ?? invite) ? (
            <ServerPanel />
          ) : view === "chat" && selected !== null ? (
            <div
              role={split ? "complementary" : undefined}
              aria-label={split ? "Call chat" : undefined}
              className={cn(
                "flex min-h-0 min-w-0 flex-1 flex-col",
                showStage && !split && "hidden",
                split &&
                  "border-border max-[1120px]:border-t min-[1120px]:w-[clamp(360px,29vw,460px)] min-[1120px]:flex-none min-[1120px]:border-l",
              )}
            >
              <ChatPane inCall={showStage} />
            </div>
          ) : (
            <Welcome onOpenNav={() => setNav(true)} />
          )}
        </main>
      </div>
    </div>
  );
}
