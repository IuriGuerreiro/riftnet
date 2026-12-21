import { useNavigate } from "@tanstack/react-router";
import {
  Bell,
  Bot,
  Info,
  KeyRound,
  LogOut,
  type LucideIcon,
  Mic,
  Smile,
  UserRound,
} from "lucide-react";

import { useLogout } from "@/api/auth";
import { VoiceSettings } from "@/call/AudioSettings";
import { Avatar } from "@/components/Avatar";
import { Wordmark } from "@/components/brand/Wordmark";
import { IconButton } from "@/components/ui/button";
import { NotificationSettings } from "@/features/notifications/NotificationSettings";
import { useNameFor } from "@/features/session/useRealtime";
import { DesktopUpdateSettings } from "@/features/updates/DesktopUpdates";
import { cn } from "@/lib/utils";
import { platform } from "@/platform";
import { useConnection } from "@/stores/connection";

import { AccountSettings } from "./AccountSettings";
import { BotSettings } from "./BotSettings";
import { PresenceSettings } from "./PresenceSettings";
import { ProfileSettings } from "./ProfileSettings";
import { navItemClass, SettingsFrame } from "./SettingsFrame";

export type SettingsTab =
  "Profile" | "Account" | "Status" | "Notifications" | "Voice and audio" | "Bots" | "About";

const NAV: [string, [SettingsTab, LucideIcon][]][] = [
  [
    "You",
    [
      ["Profile", UserRound],
      ["Account", KeyRound],
      ["Status", Smile],
    ],
  ],
  [
    "App",
    [
      ["Notifications", Bell],
      ["Voice and audio", Mic],
      ["About", Info],
    ],
  ],
  ["Developers", [["Bots", Bot]]],
];

function About() {
  return (
    <div className="space-y-6">
      <section className="rounded-xl bg-white/[0.03] p-5">
        <Wordmark className="text-lg" />
        <p className="mt-2 text-sm text-muted-foreground">
          {platform.kind === "desktop" ? "Desktop app" : "Web app"}
        </p>
      </section>
      {platform.kind === "desktop" && (
        <section className="space-y-2">
          <h3 className="text-[15px] font-semibold">Updates</h3>
          <DesktopUpdateSettings />
        </section>
      )}
    </div>
  );
}

export function SettingsScreen({
  tab,
  onTab,
  onClose,
}: {
  tab: SettingsTab;
  onTab: (tab: SettingsTab) => void;
  onClose: () => void;
}) {
  const { user: me, disconnect } = useConnection();
  const nameFor = useNameFor();
  const logout = useLogout();
  const navigate = useNavigate();

  return (
    <SettingsFrame
      title="Settings"
      nav={NAV}
      tab={tab}
      onTab={onTab}
      onClose={onClose}
      footer={
        <div className="flex items-center gap-2 pt-2 max-md:hidden">
          <button
            type="button"
            onClick={() => onTab("Profile")}
            className={cn(navItemClass, "h-10 min-w-0 flex-1 hover:bg-surface-1")}
          >
            <Avatar userId={me?.id} size="xs" />
            <span className="truncate">{me ? nameFor(me.id) : "You"}</span>
          </button>
          <IconButton
            label="Log out"
            onClick={() => {
              disconnect();
              logout.mutate(undefined, { onSettled: () => void navigate({ to: "/login" }) });
            }}
            className="grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-surface-2 hover:text-destructive"
          >
            <LogOut className="size-4" />
          </IconButton>
        </div>
      }
    >
      {tab === "Profile" && me && <ProfileSettings myId={me.id.toString()} />}
      {tab === "Account" && <AccountSettings />}
      {tab === "Status" && <PresenceSettings />}
      {tab === "Notifications" && <NotificationSettings />}
      {tab === "Voice and audio" && <VoiceSettings />}
      {tab === "Bots" && <BotSettings />}
      {tab === "About" && <About />}
    </SettingsFrame>
  );
}
