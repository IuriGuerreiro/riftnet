// INVARIANT: screen = t + s * content in container fractions (origin top-left), so the view survives fullscreen resizes.
export interface StreamView {
  s: number;
  tx: number;
  ty: number;
}

export const IDENTITY: StreamView = { s: 1, tx: 0, ty: 0 };
export const MIN_SCALE = 1;
export const MAX_SCALE = 8;
export const STEP = 1.25;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function clampView(v: StreamView): StreamView {
  const s = clamp(v.s, MIN_SCALE, MAX_SCALE);
  if (s === 1) return IDENTITY;
  return { s, tx: clamp(v.tx, 1 - s, 0), ty: clamp(v.ty, 1 - s, 0) };
}

export function zoomAt(v: StreamView, factor: number, ax = 0.5, ay = 0.5): StreamView {
  if (!Number.isFinite(factor) || factor <= 0) return v;
  const s = clamp(v.s * factor, MIN_SCALE, MAX_SCALE);
  const k = s / v.s;
  return clampView({ s, tx: ax - (ax - v.tx) * k, ty: ay - (ay - v.ty) * k });
}

export function panBy(v: StreamView, dx: number, dy: number): StreamView {
  return clampView({ s: v.s, tx: v.tx + dx, ty: v.ty + dy });
}

export function toContent(v: StreamView, x: number, y: number) {
  return { x: (x - v.tx) / v.s, y: (y - v.ty) / v.s };
}

export function wheelFactor(deltaY: number, deltaMode: number, pinch: boolean) {
  const px = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 400 : deltaY;
  return Math.exp(-clamp(px, -200, 200) * (pinch ? 0.01 : 0.002));
}

export function isZoomed(v: StreamView) {
  return v.s > 1;
}

export function viewTransform(v: StreamView) {
  return isZoomed(v) ? `translate(${v.tx * 100}%, ${v.ty * 100}%) scale(${v.s})` : undefined;
}

// INVARIANT: pointer capture on the box retargets click/dblclick to the box, so accept it too.
export function onGestureSurface(target: EventTarget | null, box: unknown) {
  return target === box || (target as { tagName?: unknown } | null)?.tagName === "VIDEO";
}

export type Grip = "solo" | "pinch" | "none";

export function gripFor(pointerType: string, button: number, laser: boolean): Grip {
  if (pointerType === "mouse") {
    if (button === 1) return "solo";
    return button === 0 && !laser ? "solo" : "none";
  }
  return laser ? "pinch" : "solo";
}
