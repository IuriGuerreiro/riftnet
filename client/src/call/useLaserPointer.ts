import { type RefObject, useEffect } from "react";

import { sendBeam } from "./laser";
import { LASER_HEARTBEAT_MS } from "./laserWire";
import { normalizePointer } from "./sharePlayWire";

// INVARIANT: laser input only draws a dot; it never feeds Share Play remote input.
export function useLaserPointer(
  video: RefObject<HTMLVideoElement | null>,
  hostId: bigint | undefined,
  active: boolean,
) {
  useEffect(() => {
    const el = video.current;
    if (!active || !el || hostId === undefined) return;
    let held: number | null = null;
    let last: { x: number; y: number } | null = null;
    let frame = 0;
    let heartbeat = 0;

    const at = (e: PointerEvent) =>
      normalizePointer(
        e.clientX,
        e.clientY,
        el.getBoundingClientRect(),
        el.videoWidth,
        el.videoHeight,
      );
    const send = () => {
      if (last) sendBeam({ host: hostId, ...last, on: true });
      else sendBeam({ host: hostId, x: 0, y: 0, on: false });
    };
    const release = () => {
      if (held === null) return;
      held = null;
      last = null;
      cancelAnimationFrame(frame);
      frame = 0;
      window.clearInterval(heartbeat);
      send();
      window.setTimeout(() => sendBeam({ host: hostId, x: 0, y: 0, on: false }), 60);
    };
    const down = (e: PointerEvent) => {
      // INVARIANT: a second finger is a pinch zoom, so the beam ends instead of following it.
      if (held !== null && e.pointerId !== held) {
        release();
        return;
      }
      if (e.button !== 0 || held !== null) return;
      const p = at(e);
      if (!p) return;
      e.preventDefault();
      held = e.pointerId;
      el.setPointerCapture(e.pointerId);
      last = p;
      send();
      heartbeat = window.setInterval(send, LASER_HEARTBEAT_MS);
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId !== held) return;
      const wasShown = last !== null;
      last = at(e);
      if (!last && wasShown) send();
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        if (held !== null && last) send();
      });
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId === held) release();
    };

    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("lostpointercapture", up);
    window.addEventListener("blur", release);
    return () => {
      release();
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      el.removeEventListener("lostpointercapture", up);
      window.removeEventListener("blur", release);
    };
  }, [video, hostId, active]);
}
