import { useState } from "react";

import { RiftnetPulse } from "@/components/brand/RiftnetPulse";
import { cn } from "@/lib/utils";

const CAPTIONS = [
  { tag: "Riftnet", line: "Voice, chat and 60fps screen share." },
  { tag: "Voice", line: "Clear voice that stays out of your way." },
  { tag: "Screen", line: "Share your screen at 60fps." },
  { tag: "Play", line: "Hand over the controls with Share Play." },
] as const;

export function BrandPanel({ className }: { className?: string }) {
  const [state, setState] = useState(0);
  const caption = CAPTIONS[state] ?? CAPTIONS[0];

  return (
    <aside
      className={cn(
        "access-art isolate flex-col items-center justify-center overflow-hidden px-8 py-24",
        className,
      )}
    >
      <div aria-hidden className="access-grid absolute inset-0 -z-10" />
      <div
        aria-hidden
        className="access-label absolute top-8 right-8 left-8 flex justify-between border-b border-white/15 pb-4"
      >
        <span>Riftnet / Signal</span>
        <span>Voice / Chat</span>
      </div>

      <div aria-hidden className="access-orbit">
        <RiftnetPulse
          size={240}
          steps={CAPTIONS.length}
          onStateChange={setState}
          className="access-orbit-mark"
        />
      </div>

      <div className="mt-7 flex min-h-24 flex-col items-center gap-3 text-center">
        <p
          key={caption.tag}
          className="access-label motion-safe:animate-in motion-safe:fade-in duration-500"
        >
          {caption.tag}
        </p>
        <p
          key={caption.line}
          className="max-w-sm text-2xl font-semibold tracking-tight text-balance text-foreground duration-500 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2"
        >
          {caption.line}
        </p>
      </div>

      <div className="mt-6 flex gap-2" aria-hidden>
        {CAPTIONS.map((c, i) => (
          <span
            key={c.tag}
            className={cn(
              "h-1 rounded-full motion-safe:transition-all motion-safe:duration-500",
              i === state ? "w-6 bg-brand" : "w-1.5 bg-white/20",
            )}
          />
        ))}
      </div>
    </aside>
  );
}
