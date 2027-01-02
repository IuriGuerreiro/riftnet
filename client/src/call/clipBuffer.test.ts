import { describe, expect, it } from "vitest";

import {
  CLIP_BITRATE,
  ClipBuffer,
  clipBufferOptions,
  clipContentType,
  clipFileName,
  type MakeRecorder,
  pickClipMimeType,
  type RecorderLike,
  type Timers,
} from "./clipBuffer";

class FakeRecorder implements RecorderLike {
  state: RecorderLike["state"] = "inactive";
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  constructor(
    readonly track: MediaStreamTrack,
    readonly mimeType: string,
  ) {}
  start() {
    this.state = "recording";
  }
  stop() {
    this.state = "inactive";
  }
  requestData() {
    queueMicrotask(() => this.emit(1));
  }
  emit(bytes: number) {
    this.ondataavailable?.({ data: new Blob([new Uint8Array(bytes)]) });
  }
}

function fakeTrack(kind = "video") {
  const t = { kind, readyState: "live", stopped: false } as unknown as MediaStreamTrack & {
    stopped: boolean;
  };
  (t as unknown as { stop: () => void }).stop = () => {
    (t as { stopped: boolean }).stopped = true;
    (t as { readyState: string }).readyState = "ended";
  };
  return t;
}

function setup(opts: { cycleMs?: number; maxLaneBytes?: number } = {}) {
  let now = 0;
  const ticks: (() => void)[] = [];
  let cancelled = 0;
  const timers: Timers = {
    now: () => now,
    every: (_ms, fn) => {
      ticks.push(fn);
      return () => cancelled++;
    },
  };
  const made: FakeRecorder[] = [];
  const makeRecorder: MakeRecorder = (track, mime) => {
    const r = new FakeRecorder(track, mime);
    made.push(r);
    return r;
  };
  const track = fakeTrack();
  const buf = new ClipBuffer(track, {
    cycleMs: opts.cycleMs ?? 60_000,
    maxLaneBytes: opts.maxLaneBytes,
    mimeType: "video/webm;codecs=vp9",
    makeRecorder,
    timers,
  });
  const advance = (ms: number) => {
    now += ms;
  };
  const tick = () => {
    for (const fn of ticks) fn();
  };
  return { buf, made, track, advance, tick, cancelled: () => cancelled };
}

describe("pickClipMimeType", () => {
  it("prefers webm, then mp4", () => {
    expect(pickClipMimeType(() => true)).toBe("video/webm;codecs=vp9");
    expect(pickClipMimeType((t) => t.startsWith("video/mp4"))).toBe("video/mp4;codecs=avc1");
    expect(pickClipMimeType(() => false)).toBeNull();
  });
  it("names files by container", () => {
    const at = new Date("2026-12-12T10:20:30Z");
    expect(clipFileName("video/webm;codecs=vp9", at)).toBe("clip-2026-12-12-10-20-30.webm");
    expect(clipFileName("video/mp4;codecs=avc1", at)).toBe("clip-2026-12-12-10-20-30.mp4");
    expect(clipContentType("video/webm;codecs=vp9")).toBe("video/webm");
  });
});

describe("ClipBuffer", () => {
  it("refuses anything but video", () => {
    expect(
      () =>
        new ClipBuffer(fakeTrack("audio"), {
          mimeType: "video/webm",
          makeRecorder: () => {
            throw new Error("never");
          },
        }),
    ).toThrow(/video only/);
  });

  it("records only the given video track", () => {
    const { made, track } = setup();
    expect(made).toHaveLength(1);
    expect(made[0]?.track).toBe(track);
  });

  it("staggers two lanes and clips the longer one", async () => {
    const { buf, made, advance, tick } = setup();
    made[0]?.emit(10);
    advance(30_000);
    tick();
    expect(made).toHaveLength(2);
    made[1]?.emit(5);
    advance(10_000);
    const clip = await buf.capture();
    expect(clip?.durationMs).toBe(40_000);
    expect(clip?.blob.size).toBe(11);
    expect(clip?.blob.type).toBe("video/webm");
  });

  it("rotates so a clip never exceeds one cycle", () => {
    const { buf, made, advance, tick } = setup({ cycleMs: 60_000 });
    for (let i = 0; i < 10; i++) {
      advance(30_000);
      tick();
    }
    expect(made.filter((r) => r.state === "recording")).toHaveLength(2);
    const ms = buf.bufferedMs();
    expect(ms).toBeGreaterThanOrEqual(30_000);
    expect(ms).toBeLessThanOrEqual(60_000);
  });

  it("caps memory per lane", () => {
    const { buf, made } = setup({ maxLaneBytes: 100 });
    for (let i = 0; i < 5; i++) made.at(-1)?.emit(40);
    expect(buf.heldBytes()).toBeLessThanOrEqual(100);
    expect(made.length).toBeGreaterThan(1);
  });

  it("drops footage when a lane restarts", () => {
    const { buf, made, advance, tick } = setup();
    made[0]?.emit(50);
    advance(30_000);
    tick();
    advance(30_000);
    tick();
    expect(made[0]?.state).toBe("inactive");
    expect(buf.heldBytes()).toBe(0);
  });

  it("cleans up everything on dispose", async () => {
    const { buf, made, track, tick, cancelled } = setup();
    made[0]?.emit(10);
    buf.dispose();
    expect(made[0]?.state).toBe("inactive");
    expect(made[0]?.ondataavailable).toBeNull();
    expect(buf.heldBytes()).toBe(0);
    expect(track.readyState).toBe("ended");
    expect(cancelled()).toBe(1);
    tick();
    expect(made).toHaveLength(1);
    expect(await buf.capture()).toBeNull();
  });

  it("does not hand out a clip if disposed mid-capture", async () => {
    const { buf, made } = setup();
    made[0]?.emit(10);
    const pending = buf.capture();
    buf.dispose();
    expect(await pending).toBeNull();
  });
});

describe("clipBufferOptions", () => {
  it("cycles at twice the clip length so clips hold N to 2N seconds", () => {
    expect(clipBufferOptions(15).cycleMs).toBe(30_000);
    expect(clipBufferOptions(30).cycleMs).toBe(60_000);
    expect(clipBufferOptions(60).cycleMs).toBe(120_000);
  });

  it("gives each lane room for a full cycle at the clip bitrate", () => {
    for (const seconds of [15, 30, 60]) {
      const { cycleMs = 0, maxLaneBytes = 0 } = clipBufferOptions(seconds);
      expect(maxLaneBytes).toBeGreaterThanOrEqual((CLIP_BITRATE / 8) * (cycleMs / 1000));
    }
  });
});
