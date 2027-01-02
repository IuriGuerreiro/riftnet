/* INVARIANT: video only. No microphone, screen-audio or remote track ever reaches a recorder.
   Two lanes start half a cycle apart and restart once per cycle, so one always holds
   cycle/2 to cycle of footage. A clip is that lane's chunks so far: a playable prefix. */

export interface RecorderLike {
  readonly mimeType: string;
  state: "inactive" | "recording" | "paused";
  ondataavailable: ((e: { data: Blob }) => void) | null;
  onerror: ((e: unknown) => void) | null;
  start(timeslice?: number): void;
  stop(): void;
  requestData(): void;
}

export type MakeRecorder = (track: MediaStreamTrack, mimeType: string) => RecorderLike;

export interface Timers {
  now(): number;
  every(ms: number, fn: () => void): () => void;
}

export interface ClipBufferOptions {
  cycleMs?: number;
  maxLaneBytes?: number;
  mimeType?: string;
  makeRecorder?: MakeRecorder;
  timers?: Timers;
}

export interface Clip {
  blob: Blob;
  mimeType: string;
  durationMs: number;
}

export const DEFAULT_CYCLE_MS = 60_000;
export const DEFAULT_MAX_LANE_BYTES = 40 * 1024 * 1024;
export const CLIP_BITRATE = 3_000_000;
const TIMESLICE_MS = 1000;

export function clipBufferOptions(seconds: number): ClipBufferOptions {
  const cycleMs = seconds * 2000;
  const laneBytes = Math.ceil((CLIP_BITRATE / 8) * (cycleMs / 1000) * 1.25);
  return { cycleMs, maxLaneBytes: Math.max(DEFAULT_MAX_LANE_BYTES, laneBytes) };
}
const LANES = 2;

// WARN: WebM first. Chromium's MP4 recorder ignores the timeslice and holds data until stop, so a rolling MP4 buffer only ever has its header.
const MIME_PREFERENCE = [
  "video/webm;codecs=vp9",
  "video/webm;codecs=vp8",
  "video/webm",
  "video/mp4;codecs=avc1",
  "video/mp4",
];

export function pickClipMimeType(
  isSupported: (type: string) => boolean = (t) =>
    typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(t),
): string | null {
  return MIME_PREFERENCE.find((t) => isSupported(t)) ?? null;
}

export function clipExtension(mimeType: string): string {
  return mimeType.startsWith("video/mp4") ? "mp4" : "webm";
}

export function clipContentType(mimeType: string): string {
  const base = mimeType.split(";")[0]?.trim();
  return base === undefined || base === "" ? "video/webm" : base;
}

export function clipFileName(mimeType: string, at: Date): string {
  const stamp = at.toISOString().slice(0, 19).replaceAll(/[:T]/g, "-");
  return `clip-${stamp}.${clipExtension(mimeType)}`;
}

const browserRecorder: MakeRecorder = (track, mimeType) =>
  new MediaRecorder(new MediaStream([track]), {
    mimeType,
    videoBitsPerSecond: CLIP_BITRATE,
  }) as unknown as RecorderLike;

const browserTimers: Timers = {
  now: () => performance.now(),
  every: (ms, fn) => {
    const id = window.setInterval(fn, ms);
    return () => window.clearInterval(id);
  },
};

interface Lane {
  recorder: RecorderLike | null;
  chunks: Blob[];
  bytes: number;
  startedAt: number;
  flushes: (() => void)[];
}

export class ClipBuffer {
  readonly mimeType: string;
  private readonly cycleMs: number;
  private readonly maxLaneBytes: number;
  private readonly make: MakeRecorder;
  private readonly timers: Timers;
  private readonly lanes: Lane[] = [];
  private next = 0;
  private stopTimer: (() => void) | null = null;
  private disposed = false;

  constructor(
    private readonly track: MediaStreamTrack,
    opts: ClipBufferOptions = {},
  ) {
    if (track.kind !== "video") throw new Error("Clips record video only");
    const mimeType = opts.mimeType ?? pickClipMimeType();
    if (!mimeType) throw new Error("This app can't record clips here");
    this.mimeType = mimeType;
    this.cycleMs = opts.cycleMs ?? DEFAULT_CYCLE_MS;
    this.maxLaneBytes = opts.maxLaneBytes ?? DEFAULT_MAX_LANE_BYTES;
    this.make = opts.makeRecorder ?? browserRecorder;
    this.timers = opts.timers ?? browserTimers;
    for (let i = 0; i < LANES; i++)
      this.lanes.push({ recorder: null, chunks: [], bytes: 0, startedAt: 0, flushes: [] });
    this.restartNext();
    this.stopTimer = this.timers.every(this.cycleMs / LANES, () => this.restartNext());
  }

  get active() {
    return !this.disposed;
  }

  bufferedMs(): number {
    const lane = this.longest();
    return lane ? this.timers.now() - lane.startedAt : 0;
  }

  heldBytes(): number {
    return this.lanes.reduce((n, l) => n + l.bytes, 0);
  }

  async capture(): Promise<Clip | null> {
    const lane = this.longest();
    if (!lane?.recorder) return null;
    const recorder = lane.recorder;
    if (recorder.state === "recording") {
      await new Promise<void>((resolve) => {
        lane.flushes.push(resolve);
        try {
          recorder.requestData();
        } catch {
          resolve();
        }
      });
    }
    if (this.disposed || lane.recorder !== recorder || lane.chunks.length === 0) return null;
    return {
      blob: new Blob(lane.chunks, { type: clipContentType(this.mimeType) }),
      mimeType: this.mimeType,
      durationMs: this.timers.now() - lane.startedAt,
    };
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.stopTimer?.();
    this.stopTimer = null;
    for (const lane of this.lanes) this.clear(lane);
    this.track.stop();
  }

  private longest(): Lane | null {
    let best: Lane | null = null;
    for (const lane of this.lanes) {
      if (!lane.recorder) continue;
      if (!best || lane.startedAt < best.startedAt) best = lane;
    }
    return best;
  }

  private restartNext() {
    if (this.disposed) return;
    const lane = this.lanes[this.next];
    this.next = (this.next + 1) % this.lanes.length;
    if (lane) this.restart(lane);
  }

  private clear(lane: Lane) {
    const old = lane.recorder;
    lane.recorder = null;
    lane.chunks = [];
    lane.bytes = 0;
    for (const done of lane.flushes.splice(0)) done();
    if (!old) return;
    old.ondataavailable = null;
    old.onerror = null;
    if (old.state !== "inactive") {
      try {
        old.stop();
      } catch (e) {
        console.warn("clip recorder stop", e);
      }
    }
  }

  private restart(lane: Lane) {
    this.clear(lane);
    if (this.disposed || this.track.readyState === "ended") return;
    const recorder = this.make(this.track, this.mimeType);
    recorder.ondataavailable = (e) => {
      if (lane.recorder !== recorder) return;
      if (e.data.size > 0) {
        lane.chunks.push(e.data);
        lane.bytes += e.data.size;
      }
      for (const done of lane.flushes.splice(0)) done();
      if (lane.bytes > this.maxLaneBytes) this.restart(lane);
    };
    recorder.onerror = () => {
      if (lane.recorder === recorder) this.clear(lane);
    };
    lane.recorder = recorder;
    lane.startedAt = this.timers.now();
    recorder.start(TIMESLICE_MS);
  }
}
