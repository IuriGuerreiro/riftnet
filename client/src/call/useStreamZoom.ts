import { type RefObject, useCallback, useEffect, useState } from "react";

import {
  IDENTITY,
  isZoomed,
  onGestureSurface,
  panBy,
  STEP,
  type StreamView,
  viewTransform,
  wheelFactor,
  zoomAt,
} from "./streamZoom";

interface Point {
  x: number;
  y: number;
}

export function useStreamZoom(
  box: RefObject<HTMLElement | null>,
  enabled: boolean,
  resetKey: unknown,
) {
  const [view, setView] = useState<StreamView>(IDENTITY);
  const [dragging, setDragging] = useState(false);
  const [seen, setSeen] = useState({ enabled, resetKey });
  if (seen.enabled !== enabled || seen.resetKey !== resetKey) {
    setSeen({ enabled, resetKey });
    setView(IDENTITY);
    setDragging(false);
  }

  useEffect(() => {
    const el = box.current;
    if (!enabled || !el) return;
    const pointers = new Map<number, Point>();
    const frac = (e: MouseEvent): Point => {
      const r = el.getBoundingClientRect();
      return {
        x: r.width ? (e.clientX - r.left) / r.width : 0.5,
        y: r.height ? (e.clientY - r.top) / r.height : 0.5,
      };
    };
    const pair = () => {
      const [a, b] = [...pointers.values()];
      return a && b
        ? {
            mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
            dist: Math.hypot(a.x - b.x, a.y - b.y),
          }
        : null;
    };

    const down = (e: PointerEvent) => {
      if (!onGestureSurface(e.target, el) || (e.pointerType === "mouse" && e.button !== 0)) return;
      if (pointers.size >= 2) return;
      pointers.set(e.pointerId, frac(e));
      el.setPointerCapture(e.pointerId);
      setDragging(true);
    };
    const move = (e: PointerEvent) => {
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      const before = pair();
      const now = frac(e);
      pointers.set(e.pointerId, now);
      const after = pair();
      if (before && after) {
        const factor = before.dist > 0 ? after.dist / before.dist : 1;
        setView((v) =>
          panBy(
            zoomAt(v, factor, before.mid.x, before.mid.y),
            after.mid.x - before.mid.x,
            after.mid.y - before.mid.y,
          ),
        );
      } else if (pointers.size === 1) {
        setView((v) => panBy(v, now.x - prev.x, now.y - prev.y));
      }
    };
    const up = (e: PointerEvent) => {
      if (!pointers.delete(e.pointerId)) return;
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
      if (pointers.size === 0) setDragging(false);
    };
    const wheel = (e: WheelEvent) => {
      if (!onGestureSurface(e.target, el)) return;
      e.preventDefault();
      const p = frac(e);
      setView((v) => zoomAt(v, wheelFactor(e.deltaY, e.deltaMode, e.ctrlKey), p.x, p.y));
    };
    const dbl = (e: MouseEvent) => {
      if (!onGestureSurface(e.target, el)) return;
      const p = frac(e);
      setView((v) => (isZoomed(v) ? IDENTITY : zoomAt(v, 2, p.x, p.y)));
    };

    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("dblclick", dbl);
    return () => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("dblclick", dbl);
    };
  }, [box, enabled, resetKey]);

  const zoomBy = useCallback((factor: number) => setView((v) => zoomAt(v, factor)), []);
  const reset = useCallback(() => setView(IDENTITY), []);
  const zoomed = isZoomed(view);

  return {
    view,
    zoomed,
    zoomIn: useCallback(() => zoomBy(STEP), [zoomBy]),
    zoomOut: useCallback(() => zoomBy(1 / STEP), [zoomBy]),
    reset,
    videoStyle: {
      transform: viewTransform(view),
      transformOrigin: "0 0",
      cursor: zoomed ? (dragging ? "grabbing" : "grab") : undefined,
    } as const,
    boxClass: enabled ? "touch-none" : undefined,
  };
}
