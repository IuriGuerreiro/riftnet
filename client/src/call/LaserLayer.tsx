import { type RefObject, useEffect, useReducer, useRef } from "react";

import { useLaser } from "./laser";
import { laserColor, opacity, placeDot } from "./laserWire";

export function LaserDots({
  video,
  hostId,
  nameFor,
  me,
}: {
  video: RefObject<HTMLVideoElement | null>;
  hostId: bigint | undefined;
  nameFor: (id: bigint) => string;
  me: bigint | undefined;
}) {
  const layer = useRef<HTMLDivElement>(null);
  const dots = useLaser((s) => s.dots);
  const [now, tick] = useReducer(() => performance.now(), 0);
  const mine = [...dots.values()].filter((d) => d.host === hostId);
  const animating = mine.length > 0;

  useEffect(() => {
    if (!animating) return;
    let frame = requestAnimationFrame(function loop() {
      tick();
      frame = requestAnimationFrame(loop);
    });
    return () => cancelAnimationFrame(frame);
  }, [animating]);

  const el = video.current;
  const box = layer.current?.getBoundingClientRect();
  return (
    <div ref={layer} aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      {el &&
        box &&
        mine.map((d) => {
          const at = placeDot(
            d.x,
            d.y,
            el.getBoundingClientRect(),
            box,
            el.videoWidth,
            el.videoHeight,
          );
          const alpha = opacity(d, now);
          if (!at || alpha <= 0) return null;
          const color = laserColor(d.sender);
          return (
            <div
              key={d.sender.toString()}
              data-testid="laser-dot"
              className="absolute"
              style={{ left: at.left, top: at.top, opacity: alpha }}
            >
              <span
                className="absolute size-[18px] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white"
                style={{
                  background: color,
                  boxShadow: `0 0 0 2px rgb(0 0 0 / 0.55), 0 0 16px 6px ${color}`,
                }}
              />
              {d.sender !== me && (
                <span
                  className="absolute top-2.5 left-2.5 rounded px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap text-black"
                  style={{ background: color }}
                >
                  {nameFor(d.sender)}
                </span>
              )}
            </div>
          );
        })}
    </div>
  );
}
