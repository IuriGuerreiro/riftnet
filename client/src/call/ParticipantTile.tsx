import { toneFor } from "@riftnet/client-shared/tone";
import { AudioLines, MicOff, MoreHorizontal, Settings2, VolumeX } from "lucide-react";

import { Avatar } from "@/components/Avatar";
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { BotBadge } from "@/features/chat/MessageFrame";
import { useNameFor } from "@/features/session/useRealtime";
import { cn } from "@/lib/utils";
import { myId, useCalls } from "@/stores/calls";
import { useProfileCard } from "@/stores/profileCard";

import { isParticipantMuted, participantVolume, useAudioSettings } from "./audioPreferences";
import { ParticipantMenu } from "./ParticipantMenu";

export function ParticipantTile({
  id,
  speaking,
  muted,
  ringing,
  small,
  onVoiceSettings,
}: {
  id: bigint;
  speaking: boolean;
  muted: boolean;
  ringing: boolean;
  small: boolean;
  onVoiceSettings: () => void;
}) {
  const nameFor = useNameFor();
  const name = nameFor(id);
  const me = id === myId();
  const isBot = useCalls((s) => s.current?.bots.some((b) => b.userId === id) ?? false);
  const localMute = useAudioSettings((s) => !me && isParticipantMuted(s, id));
  const volume = useAudioSettings((s) => participantVolume(s, id));
  const tone = toneFor(id.toString());
  const label = me ? "Voice and audio settings" : `Audio controls for ${name}`;
  const trigger = (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={me ? onVoiceSettings : undefined}
      className={cn(
        "flex size-7 items-center justify-center rounded-md bg-ink/60 text-foreground/80 after:absolute after:inset-0 hover:bg-accent hover:text-white focus-visible:outline-2 focus-visible:outline-brand-text data-[state=open]:bg-accent",
        small && "size-5",
      )}
    >
      {me ? (
        <Settings2 className="size-3.5" />
      ) : (
        <MoreHorizontal className={small ? "size-4" : "size-[18px]"} />
      )}
    </button>
  );
  const tile = (
    <div
      className={cn(
        "relative grid min-h-0 shrink-0 place-items-center overflow-hidden rounded-xl ring-inset transition-shadow",
        small ? "h-20 w-32" : "h-full w-full",
        ringing && "opacity-70",
        speaking
          ? "ring-2 ring-success"
          : "ring-1 ring-white/[0.065] hover:ring-white/25 data-[state=open]:ring-brand-text has-[[data-state=open]]:ring-brand-text",
      )}
      style={{
        background: `radial-gradient(ellipse at 50% 40%, color-mix(in srgb, ${tone.fg} 15%, var(--surface-1)), color-mix(in srgb, ${tone.bg} 36%, var(--surface-0)))`,
      }}
    >
      <span
        className={cn(
          "rounded-full transition-transform motion-reduce:transition-none",
          speaking && "scale-105",
          ringing && "animate-pulse motion-reduce:animate-none",
          small
            ? "[&>*]:size-9! [&>*]:text-sm! [@container(height<280px)]:-translate-y-1.5 [@container(height<280px)]:[&>*]:size-6! [@container(height<280px)]:[&>*]:text-xs!"
            : "[&>*]:size-[clamp(36px,22cqh,96px)]! [&>*]:text-[clamp(14px,7cqh,32px)]!",
        )}
      >
        <Avatar userId={id} size={small ? "md" : "lg"} />
      </span>
      <span
        className={cn(
          "absolute bottom-2 left-2 flex max-w-[90%] items-center gap-1.5 rounded-md bg-ink/65 px-2 py-1 text-xs font-medium",
          small && "bottom-1 left-1 px-1 py-0.5 text-[10px]",
        )}
      >
        {muted ? (
          <MicOff className="size-3 shrink-0 text-destructive" />
        ) : (
          speaking && <AudioLines className="size-3.5 shrink-0 text-success" />
        )}
        <span className="truncate">
          {name}
          {me ? " (you)" : ringing ? " · Ringing…" : ""}
        </span>
        {isBot && <BotBadge />}
      </span>
      <div
        className={cn("absolute inset-0 flex items-start justify-end gap-1.5 p-2", small && "p-1")}
      >
        {!me &&
          (localMute || volume === 0 ? (
            <VolumeX aria-label="Muted locally" className="mt-1 size-4 text-destructive" />
          ) : (
            volume !== 100 && !small && <span className="mt-1 text-xs tabular-nums">{volume}%</span>
          ))}
        {me ? trigger : <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>}
      </div>
    </div>
  );
  if (me) return tile;
  const closeProfileOnOpen = (open: boolean) => {
    if (open) useProfileCard.getState().close();
  };
  const keepProfileFocus = (event: Event) => {
    if (useProfileCard.getState().shown) event.preventDefault();
  };
  return (
    <ContextMenu onOpenChange={closeProfileOnOpen}>
      <DropdownMenu onOpenChange={closeProfileOnOpen}>
        <ContextMenuTrigger asChild>{tile}</ContextMenuTrigger>
        <DropdownMenuContent
          align="end"
          collisionPadding={8}
          onCloseAutoFocus={keepProfileFocus}
          aria-label={label}
          className="w-60"
        >
          <ParticipantMenu id={id} name={name} kind="dropdown" />
        </DropdownMenuContent>
      </DropdownMenu>
      <ContextMenuContent
        collisionPadding={8}
        onCloseAutoFocus={keepProfileFocus}
        aria-label={label}
        className="w-60 max-w-(--radix-context-menu-content-available-width)"
      >
        <ParticipantMenu id={id} name={name} kind="context" />
      </ContextMenuContent>
    </ContextMenu>
  );
}
