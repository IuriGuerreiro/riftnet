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
  X,
} from "lucide-react";
import { Dialog } from "radix-ui";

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
  const item =
    "flex h-8 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-brand";

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="animate-in fade-in fixed inset-0 z-50 bg-black/55 backdrop-blur-md duration-150" />
        <Dialog.Content
          aria-describedby={undefined}
          className="animate-in fade-in zoom-in-[0.98] fixed top-1/2 left-1/2 z-50 flex h-[min(860px,calc(100vh-3rem))] w-[min(1160px,calc(100vw-2rem))] max-md:flex-col -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-2xl border border-white/[0.06] bg-background shadow-2xl shadow-black/60 outline-none duration-150"
        >
          <nav
            aria-label="Settings"
            className="flex shrink-0 flex-col bg-ink p-2 max-md:border-b max-md:border-white/[0.04] md:w-56"
          >
            <div className="min-h-0 flex-1 overflow-y-auto max-md:flex max-md:gap-1 max-md:overflow-x-auto">
              {NAV.map(([title, tabs]) => (
                <div key={title} className="md:pt-3 max-md:contents">
                  <p className="px-2.5 pb-1 text-xs text-muted-foreground max-md:hidden">{title}</p>
                  {tabs.map(([t, Icon]) => (
                    <button
                      key={t}
                      type="button"
                      aria-current={tab === t ? "page" : undefined}
                      onClick={() => onTab(t)}
                      className={cn(
                        item,
                        "max-md:w-auto max-md:shrink-0",
                        tab === t
                          ? "bg-brand/15 font-medium text-foreground"
                          : "text-muted-foreground hover:bg-surface-1 hover:text-foreground",
                      )}
                    >
                      <Icon className="size-4 shrink-0" />
                      <span className="truncate">{t}</span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
            <div className="flex items-center gap-2 pt-2 max-md:hidden">
              <button
                type="button"
                onClick={() => onTab("Profile")}
                className={cn(item, "h-10 min-w-0 flex-1 hover:bg-surface-1")}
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
          </nav>
          <div className="flex min-w-0 flex-1 flex-col">
            <header className="flex h-12 shrink-0 items-center gap-2 border-b border-white/[0.04] px-4 text-sm">
              <Dialog.Title className="flex min-w-0 flex-1 gap-2 truncate text-sm font-medium">
                <span className="text-muted-foreground max-md:hidden">Settings</span>
                <span className="text-surface-4 max-md:hidden">/</span>
                {tab}
              </Dialog.Title>
              <Dialog.Close
                aria-label="Close settings"
                className="grid size-8 place-items-center rounded-lg hover:bg-surface-2"
              >
                <X className="size-4" />
              </Dialog.Close>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 md:px-8">
              <div className="mx-auto max-w-3xl">
                {tab === "Profile" && me && <ProfileSettings myId={me.id.toString()} />}
                {tab === "Account" && <AccountSettings />}
                {tab === "Status" && <PresenceSettings />}
                {tab === "Notifications" && <NotificationSettings />}
                {tab === "Voice and audio" && <VoiceSettings />}
                {tab === "Bots" && <BotSettings />}
                {tab === "About" && <About />}
              </div>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
