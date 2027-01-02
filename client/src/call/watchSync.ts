import type { WatchState } from "../gen/v1/calls_pb";

export interface Anchor {
  id: bigint;
  videoId: string;
  playing: boolean;
  positionMs: number;
  receivedAt: number;
}

export const DRIFT_MS = 1500;
export const RESYNC_COOLDOWN_MS = 3000;
export const SEEK_JUMP_PLAYING_MS = 2000;
export const SEEK_JUMP_PAUSED_MS = 1000;
export const APPLY_SEEK_MS = 750;

export type WatchTiming = Pick<
  WatchState,
  "id" | "videoId" | "playing" | "positionMs" | "updatedAtMs" | "serverNowMs"
>;

export function anchorFrom(w: WatchTiming, receivedAt: number): Anchor {
  const elapsed = w.playing ? Math.max(0, Number(w.serverNowMs - w.updatedAtMs)) : 0;
  return {
    id: w.id,
    videoId: w.videoId,
    playing: w.playing,
    positionMs: Number(w.positionMs) + elapsed,
    receivedAt,
  };
}

export function targetMs(a: Anchor, now: number): number {
  return a.playing ? a.positionMs + Math.max(0, now - a.receivedAt) : a.positionMs;
}

export function isUserSeek(
  baselineMs: number,
  baselineAt: number,
  playing: boolean,
  currentMs: number,
  now: number,
): boolean {
  const expected = baselineMs + (playing ? now - baselineAt : 0);
  const limit = playing ? SEEK_JUMP_PLAYING_MS : SEEK_JUMP_PAUSED_MS;
  return Math.abs(currentMs - expected) > limit;
}

export function needsResync(currentMs: number, target: number, durationMs: number): boolean {
  if (durationMs > 0 && target >= durationMs - 1000) return false;
  return Math.abs(currentMs - target) > DRIFT_MS;
}

export function isStale(next: bigint, seen: bigint | undefined): boolean {
  return seen !== undefined && next < seen;
}
