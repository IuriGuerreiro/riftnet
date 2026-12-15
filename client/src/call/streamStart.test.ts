import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { progress, readyForFullSize, startScale, StreamStart } from "./streamStart";

const at = (encoded: number, qp: number, bitrate: number, captured = encoded) => ({
  captured,
  encoded,
  qp,
  maxQp: 127,
  bitrate,
});

describe("startScale", () => {
  it("starts big screens near 360p and leaves small windows alone, guessing big when unsure", () => {
    expect(startScale({ width: 1920, height: 1080 })).toBe(3);
    expect(startScale({ width: 3840, height: 2160 })).toBe(6);
    expect(startScale({ width: 400, height: 300 })).toBe(1);
    expect(startScale({})).toBe(3);
  });
});

describe("readyForFullSize", () => {
  const first = at(100, 0, 500_000);

  it("waits while the picture is hard to send and the link looks slow", () => {
    expect(readyForFullSize(first, at(110, 1000, 1e6), at(120, 2000, 2.9e6))).toBe(false);
  });

  it("grows once the link is fast enough", () => {
    expect(readyForFullSize(first, at(110, 1000, 1e6), at(120, 2000, 3e6))).toBe(true);
  });

  it("needs a few frames of this stream, not of an earlier one", () => {
    expect(readyForFullSize(first, first, at(104, 400, 8e6))).toBe(false);
  });

  it("grows on a slow link when the picture is easy", () => {
    expect(readyForFullSize(first, at(110, 1000, 1e6), at(120, 1400, 1e6))).toBe(true);
  });

  it("grows when the screen is still, but not when frames are stuck", () => {
    const sent = at(101, 100, 6e5, 101);
    expect(readyForFullSize(first, sent, sent)).toBe(true);
    expect(readyForFullSize(first, sent, at(101, 100, 6e5, 116))).toBe(false);
    expect(readyForFullSize(first, first, first)).toBe(false);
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
    expect(progress(report(10, 2e6))).toEqual({
      captured: 20,
      encoded: 10,
      qp: 1000,
      maxQp: 127,
      bitrate: 2e6,
    });
  });
});

describe("StreamStart", () => {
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

  it("starts small and grows once", async () => {
    let bitrate = 1e6;
    const { sender, scales } = fakeSender(() => bitrate);
    const start = new StreamStart();
    start.begin(sender, track());
    await vi.advanceTimersByTimeAsync(3000);
    expect(scales).toEqual([3]);
    bitrate = 5e6;
    await vi.advanceTimersByTimeAsync(3000);
    expect(scales).toEqual([3, 1]);
  });

  it("doesn't shrink again when the same stream is routed again", async () => {
    const { sender, scales } = fakeSender(() => 5e6);
    const start = new StreamStart();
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
    const start = new StreamStart();
    const screen = track();
    start.begin(server.sender, screen);
    start.begin(direct.sender, screen);
    await vi.advanceTimersByTimeAsync(3000);
    expect(server.scales).toEqual([3]);
    expect(direct.scales).toEqual([3, 1]);
    start.stop();
  });
});
