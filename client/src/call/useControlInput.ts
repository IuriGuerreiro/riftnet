import { type RefObject, useEffect } from "react";

import type { Call } from "../gen/v1/calls_pb";
import { sendInput } from "../stores/calls";
import { type InputEvent, PING_MS, pointerOn, sendable, wheelLines } from "./sharePlayWire";

export function controlView(call: Call | null, me: bigint | undefined) {
  const c = call?.control;
  if (!c || me === undefined) return { role: "none" as const };
  if (c.hostId === me) return { role: "host" as const, other: c.controllerId, granted: c.granted };
  if (c.controllerId === me)
    return { role: "viewer" as const, other: c.hostId, granted: c.granted };
  return { role: "none" as const, busy: true };
}

export function useControlInput(video: RefObject<HTMLVideoElement | null>, active: boolean) {
  useEffect(() => {
    const el = video.current;
    if (!active || !el) return;
    const keys = new Set<string>();
    const buttons = new Set<number>();
    let pending: InputEvent | null = null;
    let frame = 0;
    let last = { x: 0.5, y: 0.5 };
    const ping = setInterval(() => sendInput({ t: "ping" }), PING_MS);

    const releaseAll = () => {
      for (const code of keys) sendInput({ t: "key", code, down: false });
      for (const b of buttons) sendInput({ t: "button", b, down: false, ...last });
      keys.clear();
      buttons.clear();
    };
    const at = (e: MouseEvent) => pointerOn(el, e);
    const move = (e: PointerEvent) => {
      const p = at(e);
      if (!p) return;
      last = p;
      pending = { t: "move", ...p };
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        if (pending) sendInput(pending);
        pending = null;
      });
    };
    const button = (down: boolean) => (e: PointerEvent) => {
      if (e.button > 2) return;
      e.preventDefault();
      const p = at(e);
      if (down) {
        el.focus();
        if (!p) return;
        last = p;
        buttons.add(e.button);
      } else if (!buttons.delete(e.button)) return;
      sendInput({ t: "button", b: e.button, down, ...(p ?? last) });
    };
    const key = (down: boolean) => (e: KeyboardEvent) => {
      if (!sendable(e.code)) return;
      e.preventDefault();
      if (down) keys.add(e.code);
      else if (!keys.delete(e.code)) return;
      sendInput({ t: "key", code: e.code, down });
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const p = at(e);
      if (!p) return;
      sendInput({
        t: "wheel",
        ...p,
        dx: wheelLines(e.deltaX, e.deltaMode),
        dy: wheelLines(e.deltaY, e.deltaMode),
      });
    };
    const noMenu = (e: Event) => e.preventDefault();
    const down = button(true);
    const up = button(false);
    const keyDown = key(true);
    const keyUp = key(false);

    el.focus();
    const listeners = new AbortController();
    const { signal } = listeners;
    el.addEventListener("pointermove", move, { signal });
    el.addEventListener("pointerdown", down, { signal });
    window.addEventListener("pointerup", up, { signal });
    el.addEventListener("keydown", keyDown, { signal });
    el.addEventListener("keyup", keyUp, { signal });
    el.addEventListener("wheel", wheel, { passive: false, signal });
    el.addEventListener("contextmenu", noMenu, { signal });
    el.addEventListener("blur", releaseAll, { signal });
    return () => {
      cancelAnimationFrame(frame);
      clearInterval(ping);
      releaseAll();
      listeners.abort();
    };
  }, [video, active]);
}
