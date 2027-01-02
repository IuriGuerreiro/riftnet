import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { captureConstraints, type Quality } from "./streamQuality";
import { StreamTuner } from "./streamTuner";
import { cardProfiles, configureDecoder, watchDecoder } from "./videoCodec";

const high = {
  mimeType: "video/H264",
  clockRate: 90000,
  sdpFmtpLine: "packetization-mode=1;profile-level-id=640034",
};
const main = { ...high, sdpFmtpLine: "packetization-mode=1;profile-level-id=4d0034" };
const vp8 = { mimeType: "video/VP8", clockRate: 90000 };
const rtx = { mimeType: "video/rtx", clockRate: 90000 };
const supported = { supported: true, powerEfficient: true };
const modes: [Quality, number, number, number, number, string][] = [
  ["1080p60", 1920, 1080, 60, 8e6, "2a"],
  ["1080p120", 1920, 1080, 120, 16e6, "33"],
  ["1440p60", 2560, 1440, 60, 14e6, "33"],
  ["1440p120", 2560, 1440, 120, 28e6, "34"],
];

function sender(codecs = [high, main, vp8], hardware = true, encodeSeconds = 0.01) {
  let frames = 0;
  const setParameters = vi
    .fn<
      (p: { encodings: { codec: RTCRtpCodec; scaleResolutionDownBy: number }[] }) => Promise<void>
    >()
    .mockResolvedValue(undefined);
  const video = {
    getParameters: () => ({ encodings: [{}], codecs }),
    setParameters,
    getStats: () =>
      Promise.resolve(
        new Map<string, object>([
          ["codec", { type: "codec", mimeType: high.mimeType }],
          [
            "rtp",
            {
              type: "outbound-rtp",
              codecId: "codec",
              framesEncoded: (frames += 30),
              qpSum: frames * 30,
              totalEncodeTime: frames * encodeSeconds,
              powerEfficientEncoder: hardware,
            },
          ],
          ["pair", { type: "candidate-pair", availableOutgoingBitrate: 28e6 }],
        ]),
      ),
  } as unknown as RTCRtpSender;
  return { video, setParameters };
}

describe("GPU screen sharing", () => {
  const encodingInfo = vi.fn().mockResolvedValue(supported);
  const decodingInfo = vi.fn().mockResolvedValue(supported);
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("window", globalThis);
    vi.stubGlobal("navigator", { mediaCapabilities: { encodingInfo, decodingInfo } });
    vi.stubGlobal("RTCRtpReceiver", {
      getCapabilities: () => ({ codecs: [vp8, main, high, rtx] }),
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it.each(modes)(
    "applies %s to capture, GPU probing and both senders",
    async (quality, width, height, framerate, bitrate, level) => {
      expect(captureConstraints(quality)).toEqual({
        width: { ideal: width, max: width },
        height: { ideal: height, max: height },
        frameRate: { ideal: framerate, max: framerate },
      });
      const tuner = new StreamTuner();
      tuner.allow(["high", "main"]);
      const profiles = await cardProfiles(quality);
      expect(encodingInfo).toHaveBeenCalledWith({
        type: "webrtc",
        video: {
          width,
          height,
          bitrate,
          framerate,
          contentType: `video/H264;level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=6400${level}`,
        },
      });
      const track = { getSettings: () => ({ width, height }) } as MediaStreamTrack;
      const failed = vi.fn();
      const server = sender();
      const direct = sender();
      for (const [index, route] of [server, direct, server].entries()) {
        await tuner.begin(route.video, track, { quality, profiles, failed });
        expect(route.setParameters).toHaveBeenLastCalledWith(
          expect.objectContaining({
            degradationPreference: "maintain-framerate-and-resolution",
            encodings: [
              {
                codec: high,
                maxBitrate: bitrate,
                maxFramerate: framerate,
                scaleResolutionDownBy: index === 0 ? height / 360 : 1,
              },
            ],
          }),
        );
        await vi.advanceTimersByTimeAsync(2000);
        expect(route.setParameters.mock.lastCall?.[0].encodings[0]?.scaleResolutionDownBy).toBe(1);
      }
      expect(failed).not.toHaveBeenCalled();
      tuner.stop();
    },
  );

  it("does not fall back to VP8 after a GPU encoder rejects the settings", async () => {
    const tuner = new StreamTuner();
    tuner.allow(["high"]);
    const { video, setParameters } = sender();
    setParameters.mockRejectedValueOnce(new Error("unsupported encoder"));
    const failed = vi.fn(() => tuner.stop());
    const track = { getSettings: () => ({}) } as MediaStreamTrack;
    await tuner.begin(video, track, { quality: "1080p120", profiles: new Set(["high"]), failed });
    expect(failed).toHaveBeenCalledOnce();
    expect(setParameters).toHaveBeenCalledOnce();
    expect(setParameters.mock.lastCall?.[0].encodings[0]?.codec).toBe(high);
  });

  it.each([
    [0.04, "maintain-framerate-and-resolution"],
    [0.24, "maintain-resolution"],
  ])("with %s s per encoded frame, uses %s", async (encodeSeconds, preference) => {
    const tuner = new StreamTuner();
    tuner.allow(["high"]);
    const { video, setParameters } = sender([high], true, encodeSeconds);
    const track = { getSettings: () => ({ width: 2560, height: 1440 }) } as MediaStreamTrack;
    const profiles = new Set(["high"] as const);
    await tuner.begin(video, track, { quality: "1440p120", profiles, failed: vi.fn() });
    await vi.advanceTimersByTimeAsync(4500);
    expect(setParameters).toHaveBeenLastCalledWith(
      expect.objectContaining({ degradationPreference: preference }),
    );
    tuner.stop();
  });

  it("stops a GPU share when the active encoder switches to software", async () => {
    const tuner = new StreamTuner();
    tuner.allow(["high"]);
    const { video, setParameters } = sender([high, vp8], false);
    const failed = vi.fn(() => tuner.stop());
    const track = { getSettings: () => ({}) } as MediaStreamTrack;
    await tuner.begin(video, track, { quality: "1440p120", profiles: new Set(["high"]), failed });
    await vi.advanceTimersByTimeAsync(1000);
    expect(failed).toHaveBeenCalledOnce();
    expect(setParameters.mock.calls.every(([p]) => p.encodings[0]?.codec === high)).toBe(true);
  });

  it("rejects a VP8-only route before attaching the track", async () => {
    const tuner = new StreamTuner();
    const { video, setParameters } = sender([vp8]);
    const failed = vi.fn(() => tuner.stop());
    await tuner.begin(video, {} as MediaStreamTrack, {
      quality: "1080p120",
      profiles: new Set(["main"]),
      failed,
    });
    expect(failed).toHaveBeenCalledOnce();
    expect(setParameters).not.toHaveBeenCalled();
  });

  const receiver = (hardware: boolean | null = false) => {
    const fake = {
      direction: "sendrecv",
      setCodecPreferences: vi.fn(),
      receiver: {
        track: { readyState: "live", muted: false },
        getStats: () =>
          Promise.resolve(
            new Map([
              [
                "in",
                {
                  type: "inbound-rtp",
                  framesDecoded: 10,
                  powerEfficientDecoder: hardware ?? undefined,
                },
              ],
            ]),
          ),
      },
      stop: vi.fn(),
    };
    return { fake, video: fake as unknown as RTCRtpTransceiver };
  };

  it("offers only GPU decoder profiles and retransmissions", async () => {
    decodingInfo.mockResolvedValueOnce({ supported: true, powerEfficient: false });
    const { video, fake } = receiver();
    expect(await configureDecoder(video)).toBe(true);
    expect(fake.setCodecPreferences).toHaveBeenCalledWith([main, rtx]);
  });

  it("keeps compatible hardware when the decoder reports only 1080p support", async () => {
    decodingInfo.mockResolvedValueOnce({}).mockResolvedValueOnce({});
    const { video, fake } = receiver();
    expect(await configureDecoder(video)).toBe(true);
    expect(fake.setCodecPreferences).toHaveBeenCalledWith([high, main, rtx]);
    expect(decodingInfo).toHaveBeenLastCalledWith(
      expect.objectContaining({
        video: expect.objectContaining({ width: 1920, height: 1080, framerate: 60 }) as object,
      }),
    );
  });

  it("disables receiving when there is no compatible GPU decoder", async () => {
    for (let i = 0; i < 4; i++) decodingInfo.mockResolvedValueOnce({});
    const { video, fake } = receiver();
    expect(await configureDecoder(video)).toBe(false);
    expect(video.direction).toBe("sendonly");
    expect(fake.setCodecPreferences).not.toHaveBeenCalled();
  });

  it("keeps decoding when mic access ends and Chrome hides GPU stats", async () => {
    const { video, fake } = receiver(null);
    const failed = vi.fn();
    watchDecoder(video, failed);
    await vi.advanceTimersByTimeAsync(2000);
    expect(fake.stop).not.toHaveBeenCalled();
    expect(failed).not.toHaveBeenCalled();
  });

  it("stops the video transceiver on software decoding", async () => {
    const { video, fake } = receiver();
    const failed = vi.fn();
    watchDecoder(video, failed);
    await vi.advanceTimersByTimeAsync(2000);
    expect(fake.stop).toHaveBeenCalledOnce();
    expect(failed).toHaveBeenCalledOnce();
  });
});
