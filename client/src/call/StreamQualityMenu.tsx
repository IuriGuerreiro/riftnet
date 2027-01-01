import { Check, Settings2 } from "lucide-react";
import { useState } from "react";

import { ContextMenuItem, ContextMenuSeparator } from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import { useAudioSettings } from "./audioPreferences";
import { qualities, type Quality, qualityNames } from "./streamQuality";

const HEIGHTS = [1080, 1440] as const;
const RATES = [60, 120] as const;

const find = (height: number, framerate: number): Quality =>
  qualityNames.find(
    (name) => qualities[name].height === height && qualities[name].framerate === framerate,
  ) ?? "1080p60";

export function StreamQualityItems({ kind }: { kind: "context" | "dropdown" }) {
  const Item = kind === "context" ? ContextMenuItem : DropdownMenuItem;
  const Separator = kind === "context" ? ContextMenuSeparator : DropdownMenuSeparator;
  const { shareQuality, update } = useAudioSettings();
  const { height, framerate } = qualities[shareQuality];
  const option = (label: string, quality: Quality, hint?: string) => (
    <Item
      key={label}
      role="menuitemradio"
      aria-checked={quality === shareQuality}
      onSelect={(event) => {
        event.preventDefault();
        update({ shareQuality: quality });
      }}
    >
      <Check className={quality === shareQuality ? "text-brand-text" : "invisible"} />
      {label}
      {hint && <span className="ml-auto text-xs text-muted-foreground">{hint}</span>}
    </Item>
  );
  const title = "px-2 py-1.5 text-xs font-semibold text-muted-foreground";
  return (
    <>
      <div className={title}>Resolution</div>
      {HEIGHTS.map((h) => option(`${h}p`, find(h, framerate)))}
      <Separator />
      <div className={title}>Frame rate</div>
      {RATES.map((fps) =>
        option(`${fps} FPS`, find(height, fps), fps === 120 ? "Experimental" : undefined),
      )}
    </>
  );
}

export function StreamQualityButton() {
  const [open, setOpen] = useState(false);
  const { height, framerate } = qualities[useAudioSettings((s) => s.shareQuality)];
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger
        title="Stream quality"
        aria-label={`Stream quality: ${height}p, ${framerate} FPS`}
        className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg bg-white/10 px-3 text-xs font-semibold hover:bg-white/20"
      >
        <Settings2 className="size-3.5" />
        <span className="[@container(width<400px)]:sr-only">
          {height}p · {framerate} FPS
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" sideOffset={10} collisionPadding={8} className="w-52">
        <StreamQualityItems kind="dropdown" />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
