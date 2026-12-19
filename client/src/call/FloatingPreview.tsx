import { GripHorizontal, Scaling } from "lucide-react";
import { type KeyboardEvent, type PointerEvent, type ReactNode, useEffect, useState } from "react";

import { useNameFor } from "@/features/session/useRealtime";
import { myId, useCalls } from "@/stores/calls";

interface Position {
  x: number;
  y: number;
  width: number;
}

function fit({ x, y, width }: Position) {
  const maxWidth = Math.min(window.innerWidth - 16, ((window.innerHeight - 48) * 16) / 9);
  width = Math.min(maxWidth, Math.max(216, width));
  return {
    x: Math.max(8, Math.min(x, window.innerWidth - width - 8)),
    y: Math.max(8, Math.min(y, window.innerHeight - (width * 9) / 16 - 40)),
    width,
  };
}

export function FloatingPreview({ children }: { children: ReactNode }) {
  const host = useCalls((s) => s.current?.sharingUserIds.find((id) => id !== myId()));
  const nameFor = useNameFor();
  const [box, setBox] = useState(() =>
    fit({ x: window.innerWidth - 336, y: window.innerHeight - 310, width: 320 }),
  );
  const [drag, setDrag] = useState<{ start: Position; x: number; y: number } | null>(null);
  useEffect(() => {
    const resize = () => setBox(fit);
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);

  function handle(resize: boolean) {
    function adjust(start: Position, dx: number, dy: number) {
      setBox(
        fit(
          resize
            ? { ...start, width: start.width + dx }
            : { ...start, x: start.x + dx, y: start.y + dy },
        ),
      );
    }
    return {
      onPointerDown(e: PointerEvent<HTMLButtonElement>) {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        setDrag({ start: box, x: e.clientX, y: e.clientY });
      },
      onPointerMove(e: PointerEvent<HTMLButtonElement>) {
        if (drag && e.currentTarget.hasPointerCapture(e.pointerId))
          adjust(drag.start, e.clientX - drag.x, e.clientY - drag.y);
      },
      onLostPointerCapture() {
        setDrag(null);
      },
      onKeyDown(e: KeyboardEvent<HTMLButtonElement>) {
        const dx = Number(e.key === "ArrowRight") - Number(e.key === "ArrowLeft");
        const dy = Number(e.key === "ArrowDown") - Number(e.key === "ArrowUp");
        if (!dx && !dy) return;
        e.preventDefault();
        adjust(box, (resize ? dx + dy : dx) * 16, dy * 16);
      },
    };
  }
  return (
    <div
      className="group/pip fixed z-40 overflow-hidden rounded-xl bg-black shadow-2xl ring-1 ring-white/10"
      style={{ left: box.x, top: box.y, width: box.width }}
    >
      {children}
      <div className="flex h-8 items-center bg-surface-1">
        <button
          type="button"
          aria-label="Move preview"
          title="Drag or use arrow keys to move"
          className="flex h-full min-w-0 flex-1 cursor-grab touch-none items-center gap-2 px-2 text-xs active:cursor-grabbing"
          {...handle(false)}
        >
          <GripHorizontal className="size-4 shrink-0 text-muted-foreground" />
          <span className="truncate">
            {host === undefined ? "Shared screen" : `${nameFor(host)}'s screen`}
          </span>
        </button>
        <button
          type="button"
          aria-label="Resize preview"
          title="Drag or use arrow keys to resize"
          className="grid size-8 cursor-nwse-resize touch-none place-items-center text-muted-foreground hover:text-foreground"
          {...handle(true)}
        >
          <Scaling className="size-4" />
        </button>
      </div>
    </div>
  );
}
