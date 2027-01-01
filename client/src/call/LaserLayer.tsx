import { type RefObject, useEffect, useId, useReducer, useRef } from "react";

import { useProfiles } from "../stores/profiles";
import { useLaser } from "./laser";
import {
  growTrails,
  laserColor,
  laserScale,
  opacity,
  placeDot,
  TRAIL_MS,
  type Trails,
} from "./laserWire";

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
  const glowId = useId();
  const layer = useRef<HTMLDivElement>(null);
  const trails = useRef<Trails>(new Map());
  const dots = useLaser((s) => s.dots);
  const profiles = useProfiles((s) => s.byId);
  const colorOf = (id: bigint) => profiles[id.toString()]?.accentColor ?? laserColor(id);
  const [now, tick] = useReducer(() => performance.now(), 0);
  const mine = [...dots.values()].filter((d) => d.host === hostId);
  const animating = mine.length > 0;

  useEffect(() => {
    if (!animating) {
      trails.current.clear();
      return;
    }
    let frame = requestAnimationFrame(function loop() {
      growTrails(trails.current, useLaser.getState().dots, hostId, performance.now());
      tick();
      frame = requestAnimationFrame(loop);
    });
    return () => cancelAnimationFrame(frame);
  }, [animating, hostId]);

  const el = video.current;
  const box = layer.current?.getBoundingClientRect();
  const rect = el?.getBoundingClientRect();
  const place = (x: number, y: number) =>
    el && box && rect ? placeDot(x, y, rect, box, el.videoWidth, el.videoHeight) : null;
  const k = laserScale(rect?.width ?? 0);

  return (
    <div ref={layer} aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <svg className="absolute inset-0 size-full overflow-visible">
        <defs>
          <filter id={glowId} x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation={2.5 * k} />
          </filter>
        </defs>
        {mine.map((d) => {
          const past = trails.current.get(d.sender);
          const alpha = opacity(d, now);
          const last = past?.at(-1);
          if (!past || !last || alpha <= 0) return null;
          const moved = last.x !== d.x || last.y !== d.y;
          const tail = moved ? [...past, { x: d.x, y: d.y, t: now }] : past;
          const color = colorOf(d.sender);
          const segments = tail.slice(1).flatMap((p, i) => {
            const prev = tail[i];
            const a = prev && place(prev.x, prev.y);
            const b = place(p.x, p.y);
            if (!a || !b) return [];
            const life = Math.max(0, 1 - (now - p.t) / TRAIL_MS);
            return [{ a, b, life, key: p.t }];
          });
          return (
            <g key={d.sender.toString()} opacity={alpha} strokeLinecap="round">
              <g filter={`url(#${glowId})`} stroke={color}>
                {segments.map((s) => (
                  <line
                    key={s.key}
                    x1={s.a.left}
                    y1={s.a.top}
                    x2={s.b.left}
                    y2={s.b.top}
                    strokeWidth={8 * k * s.life}
                    strokeOpacity={0.8 * s.life}
                  />
                ))}
              </g>
              <g stroke="white">
                {segments.map((s) => (
                  <line
                    key={s.key}
                    x1={s.a.left}
                    y1={s.a.top}
                    x2={s.b.left}
                    y2={s.b.top}
                    strokeWidth={2.5 * k * s.life}
                    strokeOpacity={s.life}
                  />
                ))}
              </g>
            </g>
          );
        })}
      </svg>
      {mine.map((d) => {
        const at = place(d.x, d.y);
        const alpha = opacity(d, now);
        if (!at || alpha <= 0) return null;
        const color = colorOf(d.sender);
        return (
          <div
            key={d.sender.toString()}
            data-testid="laser-dot"
            className="absolute"
            style={{ left: at.left, top: at.top, opacity: alpha }}
          >
            <span
              className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full"
              style={{
                width: 32 * k,
                height: 32 * k,
                background: `radial-gradient(circle, ${color} 0%, transparent 70%)`,
                opacity: 0.55,
              }}
            />
            <span
              className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full bg-white"
              style={{
                width: 6 * k,
                height: 6 * k,
                boxShadow: `0 0 ${2 * k}px ${k}px #fff, 0 0 ${5 * k}px ${2 * k}px ${color}, 0 0 ${10 * k}px ${4 * k}px ${color}`,
              }}
            />
            {d.sender !== me && (
              <span
                className="absolute left-0 -translate-x-1/2 text-xs font-bold whitespace-nowrap"
                style={{
                  bottom: 6 + 6 * k,
                  color,
                  WebkitTextStroke: "3px black",
                  paintOrder: "stroke fill",
                }}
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
