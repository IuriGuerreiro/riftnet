import { useNavigate } from "@tanstack/react-router";
import {
  Gamepad2,
  HeadphoneOff,
  Headphones,
  LogOut,
  Mic,
  MicOff,
  Settings,
  Smile,
  UserPen,
} from "lucide-react";
import { useState } from "react";

import { useLogout } from "@/api/auth";
import { AvatarWithStatus } from "@/components/AvatarWithStatus";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ActivityDialog } from "@/features/activity/ActivityDialog";
import { useNameFor } from "@/features/session/useRealtime";
import type { SettingsTab } from "@/features/settings/SettingsScreen";
import { useActivity } from "@/stores/activity";
import { useCalls } from "@/stores/calls";
import { useConnection } from "@/stores/connection";
import { useProfile } from "@/stores/profiles";

import { IconToggle } from "./parts";

const connectionLabel = {
  online: "Online",
  connecting: "Connecting…",
  offline: "Offline",
} as const;

export function UserBar({ onSettings }: { onSettings: (tab: SettingsTab) => void }) {
  const { status, error, user: me, ws, disconnect, connect } = useConnection();
  const profile = useProfile(me?.id.toString() ?? "");
  const nameFor = useNameFor();
  const logout = useLogout();
  const navigate = useNavigate();
  const muted = useCalls((s) => s.muted);
  const deafened = useCalls((s) => s.deafened);
  const toggleMute = useCalls((s) => s.toggleMute);
  const toggleDeafen = useCalls((s) => s.toggleDeafen);
  const activity = useActivity((s) => (s.published?.ws === ws ? s.published.label : ""));
  const [settingActivity, setSettingActivity] = useState(false);

  const subtitle =
    status !== "online"
      ? connectionLabel[status]
      : activity
        ? `Playing ${activity}`
        : profile?.displayName && profile.username
          ? `@${profile.username}`
          : connectionLabel.online;

  return (
    <div className="flex items-center gap-1 p-1.5">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            disabled={!me}
            aria-label="Your profile and status"
            className="flex min-w-0 flex-1 items-center gap-2.5 rounded-md p-1 text-left hover:bg-accent"
          >
            <AvatarWithStatus userId={me?.id} />
            <span className="min-w-0">
              <span className="block truncate text-[13.5px] leading-tight font-semibold">
                {me ? nameFor(me.id) : "Loading…"}
              </span>
              <span
                className="block truncate text-[11.5px] text-muted-foreground"
                title={error ?? undefined}
              >
                {subtitle}
              </span>
            </span>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="start" className="w-56">
          <DropdownMenuItem onSelect={() => onSettings("Profile")}>
            <UserPen /> Edit profile
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onSettings("Status")}>
            <Smile /> Set status
          </DropdownMenuItem>
          <DropdownMenuItem disabled={!ws} onSelect={() => setSettingActivity(true)}>
            <Gamepad2 /> {activity ? "Change activity" : "Set activity"}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            onSelect={() => {
              disconnect();
              logout.mutate(undefined, { onSettled: () => void navigate({ to: "/login" }) });
            }}
          >
            <LogOut /> Log out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {status === "offline" && (
        <button
          type="button"
          onClick={() => void connect()}
          className="px-1 text-xs text-brand-text hover:underline"
        >
          Retry
        </button>
      )}
      <IconToggle label={muted ? "Unmute" : "Mute"} on={muted} danger onClick={toggleMute}>
        {muted ? <MicOff className="size-[18px]" /> : <Mic className="size-[18px]" />}
      </IconToggle>
      <IconToggle
        label={deafened ? "Undeafen" : "Deafen"}
        on={deafened}
        danger
        onClick={toggleDeafen}
      >
        {deafened ? (
          <HeadphoneOff className="size-[18px]" />
        ) : (
          <Headphones className="size-[18px]" />
        )}
      </IconToggle>
      <IconToggle label="User settings" onClick={() => onSettings("Profile")}>
        <Settings className="size-[18px]" />
      </IconToggle>
      {settingActivity && <ActivityDialog onClose={() => setSettingActivity(false)} />}
    </div>
  );
}
