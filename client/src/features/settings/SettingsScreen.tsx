import { useNavigate } from "@tanstack/react-router";
import { Bell, Info, KeyRound, LogOut, type LucideIcon, Mic, UserRound, X } from "lucide-react";
import { Dialog } from "radix-ui";
import { useRef, useState } from "react";

import { useLogout } from "@/api/auth";
import { VoiceSettings } from "@/call/AudioSettings";
import { Avatar } from "@/components/Avatar";
import { Wordmark } from "@/components/brand/Wordmark";
import { ConfirmDialog } from "@/components/form";
import { NotificationSettings } from "@/features/notifications/NotificationSettings";
import { useNameFor } from "@/features/session/useRealtime";
import { DesktopUpdateSettings } from "@/features/updates/DesktopUpdates";
import { cn } from "@/lib/utils";
import { platform } from "@/platform";
import { useConnection } from "@/stores/connection";

import { AccountSettings } from "./AccountSettings";
import { type ProfileEditor, ProfileSettings } from "./ProfileSettings";

export type SettingsTab = "Profile" | "Account" | "Notifications" | "Voice and audio" | "About";

const NAV: [string, [SettingsTab, LucideIcon][]][] = [
  [
    "Personal",
    [
      ["Profile", UserRound],
      ["Account", KeyRound],
    ],
  ],
  [
    "App settings",
    [
      ["Notifications", Bell],
      ["Voice and audio", Mic],
      ["About", Info],
    ],
  ],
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
  const editor = useRef<ProfileEditor>(null);
  const [pending, setPending] = useState<(() => void) | null>(null);
  function leave(action: () => void) {
    const profileState = editor.current?.editState();
    if (profileState === "saving") return;
    if (profileState === "dirty") setPending(() => action);
    else action();
  }
  function select(next: SettingsTab) {
    if (next !== tab) leave(() => onTab(next));
  }
  const item =
    "flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-brand";

  return (
    <Dialog.Root open onOpenChange={(open) => !open && leave(onClose)}>
      <Dialog.Portal>
        <Dialog.Overlay className="animate-in fade-in fixed inset-0 z-50 bg-black/55 backdrop-blur-md duration-150" />
        <Dialog.Content
          aria-describedby={undefined}
          onKeyDown={(event) => {
            if ((event.ctrlKey || event.metaKey) && event.key === ",") {
              event.preventDefault();
              event.stopPropagation();
              if (!pending) leave(onClose);
            }
          }}
          className="animate-in fade-in zoom-in-[0.98] fixed top-1/2 left-1/2 z-50 flex h-[min(790px,calc(100dvh-3rem))] w-[min(1080px,calc(100vw-2rem))] max-sm:h-dvh max-sm:w-screen max-sm:rounded-none max-md:flex-col -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-2xl border border-white/[0.06] bg-background shadow-2xl shadow-black/60 outline-none duration-150"
        >
          <nav
            aria-label="Settings"
            className="flex shrink-0 flex-col bg-ink p-3 max-md:p-1.5 max-md:border-b max-md:border-white/[0.04] md:w-48 lg:w-56"
          >
            <div className="px-2.5 py-3 font-display text-lg font-medium max-md:hidden">
              Settings
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto max-md:grid max-md:grid-cols-5 max-md:gap-0.5">
              {NAV.map(([title, tabs]) => (
                <div key={title} className="md:pt-4 md:space-y-1 max-md:contents">
                  <p className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground max-md:hidden">
                    {title}
                  </p>
                  {tabs.map(([t, Icon]) => (
                    <button
                      key={t}
                      aria-label={t}
                      type="button"
                      aria-current={tab === t ? "page" : undefined}
                      onClick={() => select(t)}
                      className={cn(
                        item,
                        "max-md:min-w-0 max-md:h-13 max-md:flex-col max-md:justify-center max-md:gap-1 max-md:px-0 max-md:text-[11px]",
                        tab === t
                          ? "bg-brand/15 font-semibold text-foreground [&_svg]:text-brand-text"
                          : "text-muted-foreground hover:bg-surface-1 hover:text-foreground",
                      )}
                    >
                      <Icon className="size-4 shrink-0" />
                      <span className="truncate max-md:hidden">{t}</span>
                      <span className="md:hidden">
                        {t === "Voice and audio" ? "Audio" : t === "Notifications" ? "Alerts" : t}
                      </span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
            <div className="flex items-center gap-2 pt-2 max-md:hidden">
              <button
                type="button"
                onClick={() => select("Profile")}
                className={cn(item, "h-10 min-w-0 flex-1 hover:bg-surface-1")}
              >
                <Avatar userId={me?.id} size="xs" />
                <span className="truncate">{me ? nameFor(me.id) : "You"}</span>
              </button>
              <button
                type="button"
                aria-label="Log out"
                title="Log out"
                onClick={() =>
                  leave(() => {
                    disconnect();
                    logout.mutate(undefined, { onSettled: () => void navigate({ to: "/login" }) });
                  })
                }
                className="grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-surface-2 hover:text-destructive"
              >
                <LogOut className="size-4" />
              </button>
            </div>
          </nav>
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <header className="flex h-15 max-md:h-12 shrink-0 items-center gap-2 border-b border-border/60 px-5 md:px-8">
              <Dialog.Title className="min-w-0 flex-1 truncate font-display text-lg font-medium">
                {tab}
              </Dialog.Title>
              <Dialog.Close
                aria-label="Close settings"
                className="grid size-8 place-items-center rounded-lg hover:bg-surface-2"
              >
                <X className="size-4" />
              </Dialog.Close>
            </header>
            <div key={tab} className="min-h-0 flex-1 overflow-y-auto px-5 py-6 md:px-8">
              <div className="mx-auto max-w-3xl">
                {tab === "Profile" && me && (
                  <ProfileSettings myId={me.id.toString()} ref={editor} />
                )}
                {tab === "Account" && <AccountSettings />}
                {tab === "Notifications" && <NotificationSettings />}
                {tab === "Voice and audio" && <VoiceSettings />}
                {tab === "About" && <About />}
              </div>
            </div>
          </div>
          <ConfirmDialog
            open={pending !== null}
            title="Discard profile changes?"
            confirmLabel="Discard"
            danger
            onClose={() => setPending(null)}
            onConfirm={() => {
              pending?.();
            }}
          >
            Your unsaved edits and selected images will be lost.
          </ConfirmDialog>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
