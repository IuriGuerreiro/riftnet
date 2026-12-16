import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type Progress, progress, scaleFor, SizePicker, StreamSize } from "./streamSize";

describe("scaleFor", () => {
  it("starts near 360p, then 720p, then full size", () => {
    expect([0, 1, 2].map((size) => scaleFor({ width: 1920, height: 1080 }, size))).toEqual([
      3, 1.5, 1,
    ]);
    expect(scaleFor({ width: 3840, height: 2160 }, 0)).toBe(6);
  });

  it("leaves small windows alone and guesses big when unsure", () => {
    expect(scaleFor({ width: 400, height: 300 }, 0)).toBe(1);
    expect(scaleFor({}, 0)).toBe(3);
  });
});

interface Link {
  fps?: number;
  captured?: number;
  qp?: number;
  bitrate: number;
}

function stream() {
  const picker = new SizePicker();
  const now: Progress = { at: 0, captured: 100, encoded: 100, qp: 0, maxQp: 127, bitrate: 0 };
  const run = (seconds: number, { fps = 60, captured = 60, qp = 100, bitrate }: Link) => {
    const sizes: number[] = [];
    for (let i = 0; i < seconds * 4; i++) {
      now.at += 250;
      now.captured += captured / 4;
      now.encoded += fps / 4;
      now.qp += (qp * fps) / 4;
      now.bitrate = bitrate;
      const size = picker.next({ ...now });
      if (size !== (sizes.at(-1) ?? -1)) sizes.push(size);
    }
    return sizes;
  };
  return run;
}

describe("SizePicker", () => {
  it("stays small while the picture is hard to send and the link looks slow", () => {
    expect(stream()(10, { bitrate: 2.4e6 })).toEqual([0]);
  });

  it("follows the measured speed and skips 720p on a fast link", () => {
    const run = stream();
    expect(run(2, { bitrate: 2.5e6 })).toEqual([0, 1]);
    expect(run(2, { bitrate: 5e6 })).toEqual([2]);
    expect(stream()(2, { bitrate: 5e6 })).toEqual([0, 2]);
  });

  it("grows step by step on a slow link when the picture is easy", () => {
    expect(stream()(3, { bitrate: 1e6, qp: 40 })).toEqual([0, 1, 2]);
  });

  it("goes to full size when the screen is still, but not when frames are stuck", () => {
    const still = stream();
    still(0.5, { bitrate: 6e5 });
    expect(still(1, { bitrate: 6e5, fps: 0, captured: 0 }).at(-1)).toBe(2);
    const stuck = stream();
    stuck(0.5, { bitrate: 6e5 });
    expect(stuck(3, { bitrate: 6e5, fps: 0 })).toEqual([0]);
  });

  it("shrinks when the link slows down, and grows back after a pause", () => {
    const run = stream();
    run(5, { bitrate: 6e6 });
    expect(run(2, { bitrate: 3e6, fps: 4 })).toEqual([2, 1]);
    expect(run(2, { bitrate: 1.5e6, fps: 4 })).toEqual([1, 0]);
    expect(run(5, { bitrate: 6e6 })).toEqual([0]);
    expect(run(10, { bitrate: 6e6 })).toEqual([0, 2]);
  });

  it("goes straight to the smallest size on a very slow link", () => {
    const run = stream();
    run(5, { bitrate: 6e6 });
    expect(run(2, { bitrate: 1.5e6, fps: 0 })).toEqual([2, 0]);
  });

  it("keeps full size when frames drop for another reason", () => {
    const run = stream();
    run(5, { bitrate: 6e6 });
    expect(run(5, { bitrate: 6e6, fps: 30 })).toEqual([2]);
    expect(run(5, { bitrate: 6e6, fps: 10, qp: 50 })).toEqual([2]);
    expect(run(5, { bitrate: 6e6, fps: 1, captured: 5 })).toEqual([2]);
  });
});

const report = (encoded: number, bitrate: number) =>
  new Map<string, object>([
    ["S", { type: "media-source", frames: encoded * 2 }],
    ["C1", { type: "codec", mimeType: "video/VP8" }],
    ["C2", { type: "codec", mimeType: "video/rtx" }],
    ["O", { type: "outbound-rtp", framesEncoded: encoded, qpSum: encoded * 100, codecId: "C1" }],
    ["P1", { type: "candidate-pair", availableOutgoingBitrate: bitrate }],
    ["P2", { type: "candidate-pair" }],
  ]);

describe("progress", () => {
  it("reads the numbers of our stream", () => {
    expect(progress(report(10, 2e6))).toMatchObject({
      captured: 20,
      encoded: 10,
      qp: 1000,
      maxQp: 127,
      bitrate: 2e6,
    });
  });
});

describe("StreamSize", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("window", globalThis);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const track = () =>
    ({ getSettings: () => ({ width: 1920, height: 1080 }) }) as unknown as MediaStreamTrack;
  const fakeSender = (bitrate: () => number) => {
    const scales: (number | undefined)[] = [];
    let encoded = 0;
    const sender = {
      getParameters: () => ({ encodings: [{}] }),
      setParameters: (p: RTCRtpSendParameters) => {
        scales.push(p.encodings[0]?.scaleResolutionDownBy);
        return Promise.resolve();
      },
      getStats: () => Promise.resolve(report((encoded += 10), bitrate())),
    } as unknown as RTCRtpSender;
    return { sender, scales };
  };

  it("starts small and grows with the speed", async () => {
    let bitrate = 1e6;
    const { sender, scales } = fakeSender(() => bitrate);
    const start = new StreamSize();
    start.begin(sender, track());
    await vi.advanceTimersByTimeAsync(3000);
    expect(scales).toEqual([3]);
    bitrate = 3e6;
    await vi.advanceTimersByTimeAsync(3000);
    expect(scales).toEqual([3, 1.5]);
    bitrate = 5e6;
    await vi.advanceTimersByTimeAsync(3000);
    expect(scales).toEqual([3, 1.5, 1]);
  });

  it("doesn't shrink again when the same stream is routed again", async () => {
    const { sender, scales } = fakeSender(() => 5e6);
    const start = new StreamSize();
    const screen = track();
    start.begin(sender, screen);
    await vi.advanceTimersByTimeAsync(3000);
    start.begin(sender, screen);
    expect(scales).toEqual([3, 1]);
    start.begin(sender, track());
    expect(scales).toEqual([3, 1, 3]);
  });

  it("leaves the old link alone after a switch", async () => {
    const server = fakeSender(() => 5e6);
    const direct = fakeSender(() => 5e6);
    const start = new StreamSize();
    const screen = track();
    start.begin(server.sender, screen);
    start.begin(direct.sender, screen);
    await vi.advanceTimersByTimeAsync(3000);
    expect(server.scales).toEqual([3]);
    expect(direct.scales).toEqual([3, 1]);
    start.stop();
  });
});
