import { RotateCcw, ZoomIn, ZoomOut } from "lucide-react";

import { cn } from "@/lib/utils";

import { MAX_SCALE, MIN_SCALE } from "./streamZoom";

const btn =
  "grid size-8 place-items-center rounded-md text-white hover:bg-white/15 disabled:opacity-40 disabled:hover:bg-transparent";

export function ZoomControls({
  scale,
  onZoomIn,
  onZoomOut,
  onReset,
  panHint,
  className,
}: {
  scale: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onReset: () => void;
  panHint?: string;
  className?: string;
}) {
  const zoomed = scale > MIN_SCALE;
  return (
    <div
      role="group"
      aria-label="Stream zoom"
      title={zoomed ? panHint : undefined}
      className={cn(
        "flex items-center gap-0.5 rounded-lg bg-black/60 p-0.5 backdrop-blur transition-opacity",
        zoomed
          ? "opacity-100"
          : "opacity-0 group-hover/screen:opacity-100 focus-within:opacity-100",
        className,
      )}
    >
      <button
        type="button"
        aria-label="Zoom out"
        title="Zoom out"
        disabled={!zoomed}
        onClick={onZoomOut}
        className={btn}
      >
        <ZoomOut className="size-4" />
      </button>
      <span
        aria-live="polite"
        className="w-10 text-center text-xs font-medium text-white tabular-nums"
      >
        {Math.round(scale * 100)}%
      </span>
      <button
        type="button"
        aria-label="Zoom in"
        title="Zoom in (scroll or pinch on the stream)"
        disabled={scale >= MAX_SCALE}
        onClick={onZoomIn}
        className={btn}
      >
        <ZoomIn className="size-4" />
      </button>
      <button
        type="button"
        aria-label="Reset zoom"
        title="Reset zoom (double-click the stream)"
        disabled={!zoomed}
        onClick={onReset}
        className={btn}
      >
        <RotateCcw className="size-4" />
      </button>
    </div>
  );
}
