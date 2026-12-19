import {
  Loader2,
  Mic,
  MicOff,
  MonitorUp,
  PhoneOff,
  PhoneOutgoing,
  Signal,
  SignalLow,
  SlidersHorizontal,
} from "lucide-react";
import { useState } from "react";

import { Avatar } from "@/components/Avatar";
import { IconButton } from "@/components/ui/button";
import { useNameFor } from "@/features/session/useRealtime";
import { useOpenPlace } from "@/features/shell/useOpen";
import { cn } from "@/lib/utils";
import { useCalls } from "@/stores/calls";
import { useConnection } from "@/stores/connection";

import { CallMixer } from "./CallMixer";
import { ClipControls, ClipStatus } from "./ClipControls";
import { useCallInfo } from "./useCallInfo";
import { isWeak, useCallStats } from "./useCallStats";

export function SpeakingAvatar({
  userId,
  speaking,
  ringBg = "var(--surface-1)",
  size = "xs",
}: {
  userId: bigint;
  speaking: boolean;
  ringBg?: string;
  size?: "2xs" | "xs" | "sm" | "md" | "lg";
}) {
  return (
    <span
      className="inline-flex shrink-0 rounded-full transition-shadow duration-150 motion-reduce:transition-none"
      style={{
        boxShadow: speaking
          ? `0 0 0 2px ${ringBg}, 0 0 0 4px var(--success)`
          : `0 0 0 2px ${ringBg}`,
      }}
    >
      <Avatar userId={userId} size={size} />
    </span>
  );
}

export function CallCard() {
  const info = useCallInfo();
  const ws = useConnection((s) => s.ws);
  const { sharing, error, audioError, toggleShare } = useCalls();
  const nameFor = useNameFor();
  const go = useOpenPlace();
  const [mixer, setMixer] = useState(false);
  const stats = useCallStats(info?.joined ?? false);
  const rtt = stats?.rtt ?? null;
  const weak = isWeak(stats);
  if (!info) return null;
  const { call, ringing, connecting, joined, someoneElseSharing } = info;

  const tone = info.disconnected
    ? { bar: "bg-danger-fill", text: "text-destructive", label: "Disconnected", Icon: SignalLow }
    : ringing
      ? { bar: "bg-brand", text: "text-foreground", label: "Calling…", Icon: PhoneOutgoing }
      : connecting
        ? { bar: "bg-warning", text: "text-warning", label: "Connecting…", Icon: Loader2 }
        : weak
          ? { bar: "bg-warning", text: "text-warning", label: "Weak connection", Icon: SignalLow }
          : { bar: "bg-success", text: "text-success", label: "Connected", Icon: Signal };

  const people = call.participantIds;
  const shown = people.slice(0, people.length > 3 ? 2 : 3);
  const extra = people.length - shown.length;

  const open = () => {
    go.call(call.conversationId);
  };

  return (
    <div className="animate-in fade-in relative border-b border-border p-2.5 duration-200">
      <span className={cn("absolute inset-x-0 top-0 h-0.5", tone.bar)} />
      <button
        type="button"
        onClick={open}
        className="block w-full rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-brand"
      >
        <span className="flex items-center gap-1.5">
          <tone.Icon
            className={cn(
              "size-3.5 shrink-0",
              tone.text,
              tone.Icon === Loader2 && "animate-spin motion-reduce:animate-none",
            )}
          />
          <span className={cn("truncate text-xs font-semibold", tone.text)}>{tone.label}</span>
          {rtt !== null && joined && (
            <span
              className={cn(
                "ml-auto shrink-0 text-[11px] tabular-nums",
                weak ? "text-warning" : "text-muted-foreground",
              )}
            >
              {rtt} ms
            </span>
          )}
        </span>
        <span className="mt-0.5 flex items-center gap-1 text-xs">
          <span className="truncate font-medium text-foreground">{info.title}</span>
          <span className="shrink-0 text-muted-foreground">·</span>
          <span className="truncate text-muted-foreground">
            {ringing ? "Ringing" : info.group ? "Group call" : "Direct call"}
          </span>
        </span>
      </button>
      {(error ?? audioError) && (
        <p role="status" className="mt-1 text-[11px] text-warning">
          {error ?? audioError}
        </p>
      )}
      <div className="mt-2.5 flex items-center gap-1.5">
        {shown.map((id) => (
          <span key={id.toString()} title={nameFor(id)}>
            <SpeakingAvatar userId={id} speaking={info.isSpeaking(id)} />
          </span>
        ))}
        {extra > 0 && (
          <span className="grid size-6 place-items-center rounded-full bg-surface-2 text-[10px] font-semibold text-muted-foreground tabular-nums">
            +{extra}
          </span>
        )}
        <IconButton
          label="Call mixer"
          onClick={() => setMixer(true)}
          className="ml-auto grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-surface-2 hover:text-foreground"
        >
          <SlidersHorizontal className="size-3.5" />
        </IconButton>
        <button
          type="button"
          onClick={open}
          className="h-6 shrink-0 rounded-md px-1.5 text-[11px] font-medium text-muted-foreground hover:bg-surface-2 hover:text-foreground"
        >
          Back to call
        </button>
      </div>
      {sharing && (
        <div className="mt-2 flex h-7 items-center gap-1.5 rounded-lg border border-brand/20 bg-brand/10 px-2 text-[11px]">
          <MonitorUp className="size-3 shrink-0 text-brand-text" />
          <span className="min-w-0 flex-1 truncate font-medium text-brand-text">
            Sharing your screen
          </span>
          <ClipControls conversationId={call.conversationId} />
        </div>
      )}
      {sharing && <ClipStatus />}
      <div className="mt-2 flex items-center gap-1.5">
        <button
          type="button"
          aria-pressed={sharing}
          disabled={!info.canShare}
          title={!sharing && someoneElseSharing ? "Someone else is sharing" : undefined}
          onClick={() => ws && void toggleShare(ws)}
          className={cn(
            "flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg text-xs font-medium transition-colors disabled:opacity-50",
            sharing
              ? "bg-brand/15 text-brand-text ring-1 ring-brand/30 ring-inset hover:bg-brand/25"
              : "bg-surface-2 text-foreground hover:bg-surface-3",
          )}
        >
          <MonitorUp className="size-3.5" />
          {sharing ? "Stop sharing" : "Share screen"}
        </button>
        <IconButton
          label={ringing ? "Cancel call" : "Leave call"}
          disabled={!ws}
          onClick={info.hangUp}
          className="grid size-8 shrink-0 place-items-center rounded-lg bg-danger-fill/15 text-destructive transition-colors hover:bg-danger-fill hover:text-white"
        >
          <PhoneOff className="size-4" />
        </IconButton>
      </div>
      {mixer && <CallMixer people={people} onClose={() => setMixer(false)} />}
    </div>
  );
}

export function MobileCallBar() {
  const info = useCallInfo();
  const go = useOpenPlace();
  const ws = useConnection((s) => s.ws);
  const { muted, toggleMute, leave } = useCalls();
  if (!info) return null;
  return (
    <div className="flex shrink-0 items-center gap-2 border-b border-border bg-surface-1 px-2 py-1 md:hidden">
      <button
        type="button"
        className="flex min-w-0 flex-1 items-center gap-2 text-sm text-success"
        onClick={() => go.call(info.call.conversationId)}
        aria-label="Back to call"
      >
        <Signal className="size-4 shrink-0" />
        <span className="truncate">{info.title}</span>
      </button>
      <button
        type="button"
        className="grid size-8 place-items-center"
        onClick={toggleMute}
        aria-label={muted ? "Unmute" : "Mute"}
      >
        {muted ? <MicOff className="size-4 text-destructive" /> : <Mic className="size-4" />}
      </button>
      <button
        type="button"
        className="grid size-8 place-items-center text-destructive"
        disabled={!ws}
        onClick={() => ws && void leave(ws)}
        aria-label="Leave call"
      >
        <PhoneOff className="size-4" />
      </button>
    </div>
  );
}
