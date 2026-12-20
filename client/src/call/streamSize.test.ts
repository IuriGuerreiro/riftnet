import { describe, expect, it } from "vitest";

import type { Quality } from "./streamQuality";
import { type Progress, progress, scaleFor, SizePicker } from "./streamSize";

describe("scaleFor", () => {
  it("starts near 360p, then 720p, then full size", () => {
    expect([0, 1, 2].map((size) => scaleFor({ width: 1920, height: 1080 }, size))).toEqual([
      3, 1.5, 1,
    ]);
    expect(scaleFor({ width: 3840, height: 2160 }, 0)).toBe(6);
  });

  it.each([
    [1280, 720],
    [1366, 768],
    [1600, 900],
    [1440, 900],
    [1280, 1022],
    [2560, 1440],
  ])("keeps %ix%i on hardware across scaling steps", (width, height) => {
    for (const step of [0, 1, 2, 3]) {
      const factor = scaleFor({ width, height }, step);
      for (const dimension of [width, height]) {
        expect(Math.floor(dimension / factor) % 2).toBe(0);
        expect(Math.round(dimension / factor) % 2).toBe(0);
      }
      expect(height / factor).toBeGreaterThanOrEqual(360);
    }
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
  delay?: number;
  bitrate: number;
}

function stream({ h264 = false } = {}, quality: Quality = "1080p60") {
  const picker = new SizePicker(quality);
  const now: Progress = {
    ...progress(new Map()),
    at: 0,
    captured: 100,
    encoded: 100,
    maxQp: h264 ? 51 : 127,
    h264,
  };
  const run = (
    seconds: number,
    { fps = 60, captured = 60, qp = 100, delay = 0, bitrate }: Link,
  ) => {
    const sizes: number[] = [];
    for (let i = 0; i < seconds * 4; i++) {
      now.at += 250;
      now.captured += captured / 4;
      now.encoded += fps / 4;
      now.qp += (qp * fps) / 4;
      now.packets += 100;
      now.sendDelay += 100 * delay;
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

describe("SizePicker with H.264", () => {
  it("steps through 1080p before 1440p as 120 FPS bandwidth improves", () => {
    const run = stream({ h264: true }, "1440p120");
    const motion = { fps: 120, captured: 120, qp: 30 };
    expect(run(2, { ...motion, bitrate: 5e6 })).toEqual([0, 1]);
    expect(run(2, { ...motion, bitrate: 10e6 })).toEqual([2]);
    expect(run(2, { ...motion, bitrate: 18e6 })).toEqual([3]);
    expect(scaleFor({ width: 2560, height: 1440 }, 2)).toBeCloseTo(4 / 3);
  });

  it("settles for a second before each step up", () => {
    const run = stream({ h264: true });
    expect(run(0.75, { bitrate: 3e6, qp: 30 })).toEqual([0]);
    expect(run(1, { bitrate: 3e6, qp: 30 })).toEqual([0, 1]);
  });

  it("shrinks when the picture stays blurry at 60 FPS", () => {
    const run = stream({ h264: true });
    run(5, { bitrate: 6e6, qp: 30 });
    expect(run(2, { bitrate: 3e6, qp: 45 })).toEqual([2]);
    expect(run(2, { bitrate: 3e6, qp: 45 })).toEqual([2, 1]);
    expect(run(10, { bitrate: 2.4e6, qp: 34 })).toEqual([1]);
    expect(run(4, { bitrate: 1.2e6, qp: 48 })).toEqual([1, 0]);
  });

  it("shrinks when packets keep waiting, even if the picture claims to be sharp", () => {
    const run = stream({ h264: true });
    run(5, { bitrate: 6e6, qp: 30 });
    expect(run(4, { bitrate: 3e6, qp: 35, fps: 25, delay: 0.7 })).toEqual([2, 1]);
    expect(run(10, { bitrate: 3e6, qp: 35 })).toEqual([1]);
  });

  it("ignores a short blur after one big frame", () => {
    const run = stream({ h264: true });
    run(5, { bitrate: 6e6, qp: 30 });
    run(2, { bitrate: 4e6, qp: 51 });
    expect(run(2, { bitrate: 4e6, qp: 35 })).toEqual([2]);
    expect(run(2, { bitrate: 4e6, qp: 51 })).toEqual([2]);
  });

  it("keeps full size on a fast link, however busy the picture is", () => {
    const run = stream({ h264: true });
    run(5, { bitrate: 6e6, qp: 30 });
    expect(run(10, { bitrate: 6e6, qp: 50 })).toEqual([2]);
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
