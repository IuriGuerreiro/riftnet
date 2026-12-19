import { describe, expect, it } from "vitest";

import { StatsReader } from "./callStats";

const report = (...stats: { id: string; [key: string]: unknown }[]) =>
  new Map(stats.map((s) => [s.id, s]));

describe("StatsReader", () => {
  it("describes the stream we send", () => {
    const reader = new StatsReader();
    const at = (timestamp: number, bytesSent: number) =>
      report(
        { id: "T", type: "transport", selectedCandidatePairId: "P2" },
        { id: "P1", type: "candidate-pair", nominated: true, currentRoundTripTime: 0.9 },
        { id: "P2", type: "candidate-pair", nominated: true, currentRoundTripTime: 0.0314 },
        { id: "S", type: "media-source", kind: "video", framesPerSecond: 60 },
        { id: "C", type: "codec", mimeType: "video/H264" },
        { id: "R", type: "remote-inbound-rtp", kind: "video", fractionLost: 0.02 },
        {
          id: "O",
          type: "outbound-rtp",
          kind: "video",
          timestamp,
          bytesSent,
          framesPerSecond: 48,
          frameWidth: 1920,
          frameHeight: 1080,
          mediaSourceId: "S",
          codecId: "C",
          encoderImplementation: "OpenH264",
          powerEfficientEncoder: false,
          qualityLimitationReason: "cpu",
        },
      );
    expect(reader.read(at(1_000, 0)).video?.mbps).toBeNull();
    expect(reader.read(at(2_000, 1_000_000))).toEqual({
      rtt: 31,
      lostIn: null,
      lostOut: 2,
      video: {
        sending: true,
        width: 1920,
        height: 1080,
        fps: 48,
        captureFps: 60,
        mbps: 8,
        codec: "H264",
        coder: "OpenH264",
        hardware: false,
        limit: "cpu",
      },
    });
  });

  it("counts only recent loss", () => {
    const reader = new StatsReader();
    const at = (packetsReceived: number, packetsLost: number) =>
      reader.read(
        report({ id: "I", type: "inbound-rtp", kind: "audio", packetsReceived, packetsLost }),
      ).lostIn;
    expect(at(1_000, 500)).toBeNull();
    expect(at(1_090, 510)).toBeCloseTo(10);
    for (let i = 1; i < 10; i++) at(1_090 + i * 50, 510);
    expect(at(1_600, 510)).toBe(0);
  });
});
