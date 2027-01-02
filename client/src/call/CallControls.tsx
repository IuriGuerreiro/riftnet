import {
  ChevronUp,
  HeadphoneOff,
  Headphones,
  Mic,
  MicOff,
  MonitorUp,
  PhoneOff,
  Settings2,
  SlidersHorizontal,
  Square,
} from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { useCalls } from "@/stores/calls";
import { useConnection } from "@/stores/connection";

import { QuickAudioSettings } from "./AudioSettings";
import { BotsButton } from "./BotsButton";
import { CallMixer } from "./CallMixer";
import { StreamQualityItems } from "./StreamQualityMenu";
import { useCallInfo } from "./useCallInfo";
import { WatchButton } from "./WatchTogether";

function AudioButton({ input, onVoiceSettings }: { input: boolean; onVoiceSettings: () => void }) {
  const [open, setOpen] = useState(false);
  const { muted, deafened, toggleMute, toggleDeafen } = useCalls();
  const active = input ? muted : deafened;
  const Icon = input ? (muted ? MicOff : Mic) : deafened ? HeadphoneOff : Headphones;
  const label = input ? (muted ? "Unmute" : "Mute") : deafened ? "Undeafen" : "Deafen";
  const settings = input ? "Microphone settings" : "Speaker settings";
  return (
    <div
      className={cn("flex rounded-xl bg-surface-3", active && "bg-destructive/15 text-destructive")}
    >
      <Button
        size="icon-lg"
        variant="ghost"
        title={label}
        aria-label={label}
        aria-pressed={active}
        onClick={input ? toggleMute : toggleDeafen}
        className="rounded-l-xl rounded-r-none hover:bg-white/10 max-sm:size-8"
      >
        <Icon className="size-[18px]" />
      </Button>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            size="icon-xs"
            variant="ghost"
            title={settings}
            aria-label={settings}
            className="h-auto w-5 rounded-l-none rounded-r-xl border-l border-white/10 hover:bg-white/10 data-[state=open]:bg-white/10"
          >
            <ChevronUp className="size-3" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          side="top"
          sideOffset={12}
          collisionPadding={8}
          aria-label={settings}
          className="max-h-[var(--radix-popover-content-available-height)] w-80 max-w-[calc(100vw-16px)] space-y-3 overflow-y-auto rounded-xl shadow-pop"
        >
          <h3 className="font-semibold">{settings}</h3>
          <QuickAudioSettings input={input} />
          <Button
            variant="secondary"
            className="w-full"
            onClick={() => {
              setOpen(false);
              onVoiceSettings();
            }}
          >
            <Settings2 />
            Voice and audio settings
          </Button>
        </PopoverContent>
      </Popover>
    </div>
  );
}

function ShareButton({ label, disabled }: { label: string; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const ws = useConnection((s) => s.ws);
  const { sharing, toggleShare } = useCalls();
  return (
    <div
      className={cn("flex rounded-xl bg-surface-3", sharing && "bg-brand-fill")}
      onContextMenu={(event) => {
        event.preventDefault();
        setOpen(true);
      }}
    >
      <Button
        size="icon-lg"
        variant="ghost"
        className="rounded-l-xl rounded-r-none hover:bg-white/10 max-sm:size-8"
        aria-label={label}
        title={label}
        aria-pressed={sharing}
        disabled={disabled}
        onClick={() => ws && void toggleShare(ws)}
      >
        {sharing ? <Square className="fill-current" /> : <MonitorUp className="size-[18px]" />}
      </Button>
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger asChild>
          <Button
            size="icon-xs"
            variant="ghost"
            title="Stream quality"
            aria-label="Stream quality"
            className="h-auto w-5 rounded-l-none rounded-r-xl border-l border-white/10 hover:bg-white/10 data-[state=open]:bg-white/10"
          >
            <ChevronUp className="size-3" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" sideOffset={12} collisionPadding={8} className="w-52">
          <StreamQualityItems kind="dropdown" />
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

export function CallControls({ onVoiceSettings }: { onVoiceSettings: () => void }) {
  const info = useCallInfo();
  const ws = useConnection((s) => s.ws);
  const sharing = useCalls((s) => s.sharing);
  const [mixer, setMixer] = useState(false);
  if (!info) return null;
  const shareLabel = sharing ? "Stop sharing" : (info.shareBlocked ?? "Share screen");
  const leaveLabel = info.ringing ? "Cancel call" : "Leave call";
  return (
    <div className="flex shrink-0 items-center justify-center gap-2 px-1 py-3 max-sm:gap-1 max-sm:py-2">
      <AudioButton input onVoiceSettings={onVoiceSettings} />
      <AudioButton input={false} onVoiceSettings={onVoiceSettings} />
      <ShareButton label={shareLabel} disabled={!info.canShare} />
      <WatchButton disabled={!info.canWatch} />
      <BotsButton call={info.call} disabled={!info.joined} />
      <Button
        size="icon-lg"
        variant="secondary"
        className="rounded-xl max-sm:size-8"
        aria-label="Call mixer"
        title="Call mixer"
        onClick={() => setMixer(true)}
      >
        <SlidersHorizontal className="size-[18px]" />
      </Button>
      <span className="mx-1 h-6 w-px bg-border max-sm:hidden" />
      <Button
        size="icon-lg"
        variant="destructive"
        className="w-14 rounded-xl max-sm:size-8"
        aria-label={leaveLabel}
        title={leaveLabel}
        disabled={!ws}
        onClick={info.hangUp}
      >
        <PhoneOff className="size-[18px]" />
      </Button>
      {mixer && <CallMixer people={info.call.participantIds} onClose={() => setMixer(false)} />}
    </div>
  );
}
