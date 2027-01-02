import {
  ChevronDown,
  MessageSquare,
  RotateCcw,
  SlidersHorizontal,
  UserRound,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useEffect, useState } from "react";

import {
  ContextMenuItem,
  ContextMenuPortal,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
} from "@/components/ui/context-menu";
import {
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@/components/ui/dropdown-menu";
import { useOpenPlace } from "@/features/shell/useOpen";
import { voiceReceiver } from "@/stores/calls";
import { useProfileCard } from "@/stores/profileCard";
import { useProfile } from "@/stores/profiles";

import { isParticipantMuted, participantVolume, useAudioSettings } from "./audioPreferences";
import { EQ_LIMIT_DB, eqBands, isFlatEq, useVoiceEq, voiceEqFor } from "./voiceEq";

function VoiceStats({ id }: { id: bigint }) {
  const [stats, setStats] = useState<RTCInboundRtpStreamStats>();
  useEffect(() => {
    let active = true;
    async function sample() {
      const report = await voiceReceiver(id)?.getStats();
      let audio: RTCInboundRtpStreamStats | undefined;
      report?.forEach((item: RTCInboundRtpStreamStats) => {
        if (item.type === "inbound-rtp" && item.kind === "audio") audio = item;
      });
      if (active) setStats(audio);
    }
    const refresh = () =>
      void sample().catch(() => {
        if (active) setStats(undefined);
      });
    refresh();
    const timer = window.setInterval(refresh, 1500);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [id]);
  if (!stats) return null;
  return (
    <div className="flex justify-between gap-2 border-t border-border mt-1 px-2 pt-2 pb-1 text-[11px] text-muted-foreground tabular-nums">
      {stats.jitter !== undefined && <span>Jitter {Math.round(stats.jitter * 1000)} ms</span>}
      {stats.packetsLost !== undefined && <span>Packets lost {stats.packetsLost}</span>}
    </div>
  );
}

type MenuKind = "context" | "dropdown";

function MenuSlider({
  kind,
  label,
  value,
  min = 0,
  max,
  unit,
  onChange,
}: {
  kind: MenuKind;
  label: string;
  value: number;
  min?: number;
  max: number;
  unit: string;
  onChange: (value: number) => void;
}) {
  const Item = kind === "context" ? ContextMenuItem : DropdownMenuItem;
  const display = `${value > 0 && min < 0 ? "+" : ""}${value}${unit}`;
  return (
    <label className="block rounded-sm px-2 py-1.5 text-sm focus-within:bg-accent">
      <span className="flex items-center justify-between gap-2">
        {label}
        <span className="text-xs tabular-nums text-muted-foreground">{display}</span>
      </span>
      <Item
        asChild
        textValue={label}
        className="mt-1 block w-full cursor-pointer p-0 accent-[var(--rift-violet)]"
        onSelect={(event) => event.preventDefault()}
      >
        <input
          type="range"
          role="slider"
          aria-label={label}
          aria-valuetext={display}
          min={min}
          max={max}
          value={value}
          onKeyDownCapture={(event) => {
            if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key))
              event.stopPropagation();
          }}
          onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
        />
      </Item>
    </label>
  );
}

interface ParticipantMenuProps {
  id: bigint;
  name: string;
  kind: MenuKind;
}

function EqualizerMenu({ id, name, kind }: ParticipantMenuProps) {
  const context = kind === "context";
  const Item = context ? ContextMenuItem : DropdownMenuItem;
  const Separator = context ? ContextMenuSeparator : DropdownMenuSeparator;
  const Sub = context ? ContextMenuSub : DropdownMenuSub;
  const SubTrigger = context ? ContextMenuSubTrigger : DropdownMenuSubTrigger;
  const Portal = context ? ContextMenuPortal : DropdownMenuPortal;
  const SubContent = context ? ContextMenuSubContent : DropdownMenuSubContent;
  const { people, setBand, reset } = useVoiceEq();
  const gains = voiceEqFor(people, id);
  const flat = isFlatEq(gains);
  const [expanded, setExpanded] = useState(false);
  const [compact, setCompact] = useState(() => window.innerWidth < 680);
  useEffect(() => {
    const media = window.matchMedia("(width < 680px)");
    const update = () => setCompact(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const title = (
    <>
      <SlidersHorizontal />
      Equalizer{!flat && <span className="text-xs text-muted-foreground">Custom</span>}
    </>
  );
  const controls = (
    <>
      {eqBands.map(({ label, frequency }, index) => (
        <MenuSlider
          kind={kind}
          key={frequency}
          label={label}
          min={-EQ_LIMIT_DB}
          max={EQ_LIMIT_DB}
          value={gains[index] ?? 0}
          unit=" dB"
          onChange={(gain) => setBand(id, index, gain)}
        />
      ))}
      <Separator />
      <Item
        disabled={flat}
        onSelect={(event) => {
          event.preventDefault();
          reset(id);
        }}
      >
        <RotateCcw />
        Reset EQ
      </Item>
    </>
  );
  if (compact)
    return (
      <>
        <Item
          aria-expanded={expanded}
          onSelect={(event) => {
            event.preventDefault();
            setExpanded(!expanded);
          }}
        >
          {title}
          <ChevronDown className={expanded ? "ml-auto rotate-180" : "ml-auto"} />
        </Item>
        {expanded && controls}
      </>
    );
  return (
    <Sub>
      <SubTrigger className="gap-2">{title}</SubTrigger>
      <Portal>
        <SubContent
          aria-label={`Equalizer for ${name}`}
          collisionPadding={8}
          className="max-h-[calc(100vh-16px)] w-52 overflow-y-auto"
        >
          {controls}
        </SubContent>
      </Portal>
    </Sub>
  );
}

export function ParticipantMenu({ id, name, kind }: ParticipantMenuProps) {
  const context = kind === "context";
  const Item = context ? ContextMenuItem : DropdownMenuItem;
  const Separator = context ? ContextMenuSeparator : DropdownMenuSeparator;
  const go = useOpenPlace();
  const username = useProfile(id.toString())?.username;
  const toggleProfile = useProfileCard((s) => s.toggle);
  const prefs = useAudioSettings();
  const muted = isParticipantMuted(prefs, id);
  const volume = participantVolume(prefs, id);
  return (
    <>
      <div className="truncate px-2 py-1.5 text-xs font-semibold text-muted-foreground">{name}</div>
      <MenuSlider
        kind={kind}
        label="Volume"
        value={volume}
        max={200}
        unit="%"
        onChange={(value) => prefs.setPersonVolume(id, value)}
      />
      <Item
        onSelect={(event) => {
          event.preventDefault();
          prefs.togglePersonMute(id);
        }}
      >
        {muted ? <Volume2 /> : <VolumeX />}
        {muted ? "Unmute locally" : "Mute locally"}
      </Item>
      <Item
        disabled={!muted && volume === 100}
        onSelect={(event) => {
          event.preventDefault();
          prefs.setPersonVolume(id, 100);
          if (muted) prefs.togglePersonMute(id);
        }}
      >
        <RotateCcw />
        Reset volume
      </Item>
      <EqualizerMenu id={id} name={name} kind={kind} />
      <Separator />
      <Item
        onSelect={(event) => {
          if (event.target instanceof HTMLElement)
            toggleProfile(id.toString(), event.target.getBoundingClientRect());
        }}
      >
        <UserRound />
        View profile
      </Item>
      <Item
        disabled={!username}
        onSelect={() => {
          if (username) go.dm(username);
        }}
      >
        <MessageSquare />
        Message
      </Item>
      <VoiceStats id={id} />
    </>
  );
}
