import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { report } from "./streamReport.fixture";
import { StreamTuner } from "./streamTuner";

describe("StreamTuner", () => {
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
      getParameters: () => ({ encodings: [{}], codecs: [] }),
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
    const start = new StreamTuner();
    void start.begin(sender, track());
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
    const start = new StreamTuner();
    const screen = track();
    void start.begin(sender, screen);
    await vi.advanceTimersByTimeAsync(3000);
    void start.begin(sender, screen);
    expect(scales).toEqual([3, 1]);
    void start.begin(sender, track());
    expect(scales).toEqual([3, 1, 3]);
  });

  it("leaves the old link alone after a switch", async () => {
    const server = fakeSender(() => 5e6);
    const direct = fakeSender(() => 5e6);
    const start = new StreamTuner();
    const screen = track();
    void start.begin(server.sender, screen);
    void start.begin(direct.sender, screen);
    await vi.advanceTimersByTimeAsync(3000);
    expect(server.scales).toEqual([3]);
    expect(direct.scales).toEqual([3, 1]);
    start.stop();
  });

  const VP8 = { mimeType: "video/VP8" };
  const HIGH = {
    mimeType: "video/H264",
    sdpFmtpLine: "packetization-mode=1;profile-level-id=640034",
  };
  const cardSender = ({ onCard = true, fails = false, encoder = "" } = {}) => {
    vi.stubGlobal("navigator", {
      mediaCapabilities: {
        encodingInfo: () => Promise.resolve({ supported: true, powerEfficient: true }),
      },
    });
    const used: string[] = [];
    const scales: (number | undefined)[] = [];
    let busy = false;
    let encoded = 0;
    const sender = {
      getParameters: () => ({ encodings: [{}], codecs: [VP8, HIGH] }),
      setParameters: async (p: {
        encodings: { codec: typeof VP8; scaleResolutionDownBy: number }[];
      }) => {
        expect(busy).toBe(false);
        busy = true;
        await new Promise((r) => setTimeout(r, 50));
        busy = false;
        const type = p.encodings[0]?.codec.mimeType ?? "";
        if (fails && type === HIGH.mimeType) throw new Error("no encoder");
        if (used.at(-1) !== type) used.push(type);
        scales.push(p.encodings[0]?.scaleResolutionDownBy);
      },
      getStats: () => {
        encoded += 10;
        const stats = report(encoded, 5e6);
        const type = used.at(-1);
        stats.set("C1", { type: "codec", mimeType: type });
        stats.set("O", {
          ...stats.get("O"),
          qpSum: encoded * 30,
          powerEfficientEncoder: type !== VP8.mimeType && onCard,
          encoderImplementation: encoder,
        });
        return Promise.resolve(stats);
      },
    } as unknown as RTCRtpSender;
    return { sender, used, scales };
  };

  it("uses the card and follows who can play it", async () => {
    const { sender, used } = cardSender();
    const tuner = new StreamTuner();
    tuner.allow(["high", "main"]);
    await vi.advanceTimersByTimeAsync(0);
    void tuner.begin(sender, track());
    await vi.advanceTimersByTimeAsync(5000);
    expect(used).toEqual(["video/H264"]);
    tuner.allow([]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(used).toEqual(["video/H264", "video/VP8"]);
    tuner.allow(["high", "main"]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(used).toEqual(["video/H264", "video/VP8", "video/H264"]);
    tuner.stop();
  });

  it("leaves Chrome's blocky encoder at once, and skips it for later streams", async () => {
    const { sender, used, scales } = cardSender({ encoder: "D3D12VideoEncodeAccelerator" });
    const tuner = new StreamTuner();
    tuner.allow(["high"]);
    await vi.advanceTimersByTimeAsync(0);
    void tuner.begin(sender, track());
    await vi.advanceTimersByTimeAsync(600);
    expect(used).toEqual(["video/H264", "video/VP8"]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(scales.at(-1)).toBe(1);
    void tuner.begin(sender, track());
    await vi.advanceTimersByTimeAsync(5000);
    expect(used).toEqual(["video/H264", "video/VP8"]);
    tuner.stop();
  });

  it("starts small again when a swap starts a new card encoder", async () => {
    const { sender, scales } = cardSender();
    const tuner = new StreamTuner();
    void tuner.begin(sender, track());
    await vi.advanceTimersByTimeAsync(5000);
    expect(scales).toEqual([3, 1]);
    tuner.allow(["high"]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(scales).toEqual([3, 1, 3, 1]);
    tuner.allow([]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(scales).toEqual([3, 1, 3, 1, 1]);
    tuner.stop();
  });

  it.each([{ onCard: false }, { fails: true }])(
    "stays on VP8 for the stream when the card lets us down: %o",
    async (problem) => {
      const { sender, used } = cardSender(problem);
      const tuner = new StreamTuner();
      tuner.allow(["high"]);
      await vi.advanceTimersByTimeAsync(0);
      void tuner.begin(sender, track());
      await vi.advanceTimersByTimeAsync(10_000);
      expect(used.at(-1)).toBe("video/VP8");
      const changes = used.length;
      tuner.allow([]);
      tuner.allow(["high"]);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(used).toHaveLength(changes);
      tuner.stop();
    },
  );

  it("keeps VP8 after pause and resume on the same track, and resets on a new track", async () => {
    const { sender, used, scales } = cardSender({ onCard: false });
    const tuner = new StreamTuner();
    tuner.allow(["high"]);
    await vi.advanceTimersByTimeAsync(0);
    const screen = track();
    void tuner.begin(sender, screen);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(used).toEqual(["video/H264", "video/VP8"]);
    tuner.stop();

    const beforeResume = scales.length;
    void tuner.begin(sender, screen);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(used).toEqual(["video/H264", "video/VP8"]);
    expect(scales[beforeResume]).toBe(3);

    void tuner.begin(sender, track());
    await vi.advanceTimersByTimeAsync(100);
    expect(used).toEqual(["video/H264", "video/VP8", "video/H264"]);
    tuner.stop();
  });

  it("moves a running stream to a new quality", async () => {
    const { sender } = cardSender();
    const sent: RTCRtpEncodingParameters[] = [];
    const set = sender.setParameters.bind(sender);
    sender.setParameters = (p) => {
      sent.push({ ...p.encodings[0] });
      return set(p);
    };
    const tuner = new StreamTuner();
    tuner.allow(["high"]);
    const screen = track();
    const share = (quality: "1080p60" | "1440p120") => ({
      quality,
      profiles: new Set(["high"] as const),
      failed: vi.fn(),
    });
    const before = share("1080p60");
    void tuner.begin(sender, screen, before);
    await vi.advanceTimersByTimeAsync(3000);
    expect(sent.at(-1)).toMatchObject({ maxBitrate: 8e6, maxFramerate: 60 });
    const after = share("1440p120");
    void tuner.begin(sender, screen, after);
    await vi.advanceTimersByTimeAsync(3000);
    expect(sent.at(-1)).toMatchObject({ maxBitrate: 28e6, maxFramerate: 120 });
    expect(before.failed).not.toHaveBeenCalled();
    expect(after.failed).not.toHaveBeenCalled();
    tuner.stop();
  });
});
