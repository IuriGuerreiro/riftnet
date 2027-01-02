export const LASER = "laser";
export const LASER_BYTES = 13;
export const LASER_HEARTBEAT_MS = 150;
export const LASER_STALE_MS = 1200;
export const LASER_FADE_MS = 250;

const MAX = 0xffff;

export interface Beam {
  host: bigint;
  x: number;
  y: number;
  on: boolean;
}

export interface Received extends Beam {
  sender: bigint;
}

const quantize = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * MAX);

export function encodeLaser(b: Beam): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(LASER_BYTES);
  const view = new DataView(out.buffer);
  view.setBigUint64(0, b.host, false);
  view.setUint16(8, quantize(b.x), false);
  view.setUint16(10, quantize(b.y), false);
  view.setUint8(12, b.on ? 1 : 0);
  return out;
}

export function decodeLaser(data: ArrayBuffer): Received | null {
  if (data.byteLength !== 8 + LASER_BYTES) return null;
  const view = new DataView(data);
  return {
    sender: view.getBigUint64(0, false),
    host: view.getBigUint64(8, false),
    x: view.getUint16(16, false) / MAX,
    y: view.getUint16(18, false) / MAX,
    on: (view.getUint8(20) & 1) === 1,
  };
}

export interface Dot {
  sender: bigint;
  host: bigint;
  x: number;
  y: number;
  at: number;
  releasedAt: number | null;
}

export type Dots = ReadonlyMap<bigint, Dot>;

export function applyBeam(dots: Dots, b: Received, now: number): Map<bigint, Dot> {
  const next = new Map(dots);
  const prev = dots.get(b.sender);
  if (b.on) {
    next.set(b.sender, {
      sender: b.sender,
      host: b.host,
      x: b.x,
      y: b.y,
      at: now,
      releasedAt: null,
    });
  } else if (prev?.releasedAt === null) {
    next.set(b.sender, { ...prev, at: now, releasedAt: now });
  }
  return next;
}

export function opacity(d: Dot, now: number): number {
  const end = d.releasedAt ?? (now - d.at > LASER_STALE_MS ? d.at + LASER_STALE_MS : null);
  if (end === null) return 1;
  return Math.max(0, 1 - (now - end) / LASER_FADE_MS);
}

export function prune(dots: Dots, now: number): Map<bigint, Dot> {
  const next = new Map<bigint, Dot>();
  for (const [k, d] of dots) if (opacity(d, now) > 0) next.set(k, d);
  return next;
}

export function allowed(
  call: { sharingUserIds: bigint[]; laserUserIds: bigint[]; participantIds: bigint[] } | null,
  sender: bigint,
  host: bigint,
): boolean {
  if (!call) return false;
  return (
    call.sharingUserIds.includes(host) &&
    call.laserUserIds.includes(host) &&
    call.participantIds.includes(sender)
  );
}

const COLORS = [
  "#ff3b5c",
  "#22d3ee",
  "#a3e635",
  "#facc15",
  "#f472b6",
  "#fb923c",
  "#a78bfa",
  "#34d399",
];

export function laserColor(id: bigint): string {
  let h = 2166136261;
  const s = id.toString();
  for (let i = 0; i < s.length; i += 1) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return COLORS[Math.abs(h) % COLORS.length] ?? "#ff3b5c";
}

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function placeDot(
  x: number,
  y: number,
  video: Box,
  layer: Box,
  videoWidth: number,
  videoHeight: number,
): { left: number; top: number } | null {
  if (!video.width || !video.height || !videoWidth || !videoHeight) return null;
  const scale = Math.min(video.width / videoWidth, video.height / videoHeight);
  const w = videoWidth * scale;
  const h = videoHeight * scale;
  return {
    left: video.left - layer.left + (video.width - w) / 2 + x * w,
    top: video.top - layer.top + (video.height - h) / 2 + y * h,
  };
}

export const TRAIL_MS = 180;
const TRAIL_POINTS = 24;

interface TrailPoint {
  x: number;
  y: number;
  t: number;
}

export type Trails = Map<bigint, TrailPoint[]>;

export function growTrails(trails: Trails, dots: Dots, host: bigint | undefined, now: number) {
  for (const [sender, d] of dots) {
    if (d.host !== host || d.releasedAt !== null) continue;
    const tail = trails.get(sender) ?? [];
    const last = tail.at(-1);
    if (last?.x !== d.x || last.y !== d.y) tail.push({ x: d.x, y: d.y, t: now });
    if (tail.length > TRAIL_POINTS) tail.splice(0, tail.length - TRAIL_POINTS);
    trails.set(sender, tail);
  }
  for (const [sender, tail] of trails) {
    const fresh = tail.filter((p) => now - p.t < TRAIL_MS);
    if (fresh.length === 0 || !dots.has(sender)) trails.delete(sender);
    else trails.set(sender, fresh);
  }
}

export function laserScale(shownWidth: number): number {
  return Math.min(1, Math.max(0.6, shownWidth / 1600));
}
