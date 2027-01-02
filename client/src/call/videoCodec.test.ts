import { afterEach, describe, expect, it, vi } from "vitest";

import { type Progress, progress } from "./streamSize";
import { cardProfiles, CardWatch, pickCodec, type Profile } from "./videoCodec";

const h264 = (id: string, mode = 1) => ({
  mimeType: "video/H264",
  clockRate: 90000,
  sdpFmtpLine: `level-asymmetry-allowed=1;packetization-mode=${mode};profile-level-id=${id}`,
});
const vp8 = { mimeType: "video/VP8", clockRate: 90000 };
const windows = [vp8, h264("42e034"), h264("4d0034", 0), h264("4d0034"), h264("640034")];

describe("pickCodec", () => {
  const pick = (codecs: RTCRtpCodec[], ...usable: Profile[]) => pickCodec(codecs, new Set(usable));

  it("prefers High, then Main, then VP8", () => {
    expect(pick(windows, "main", "high")).toBe(windows[4]);
    expect(pick(windows, "main")).toBe(windows[3]);
    expect(pick(windows)).toBe(vp8);
  });

  it("uses VP8 when the link lacks the format, never baseline", () => {
    expect(pick([h264("42e034"), vp8], "high", "main")).toBe(vp8);
    expect(pick([], "high")).toBeUndefined();
  });
});

describe("cardProfiles", () => {
  afterEach(() => vi.unstubAllGlobals());

  const card = (answer: (type: string) => Promise<object>) =>
    vi.stubGlobal("navigator", {
      mediaCapabilities: {
        encodingInfo: (q: { video: { contentType: string } }) => answer(q.video.contentType),
      },
    });

  it("keeps only what the graphics card encodes", async () => {
    card((type) => Promise.resolve({ supported: true, powerEfficient: type.includes("=4d00") }));
    expect([...(await cardProfiles())]).toEqual(["main"]);
  });

  it("finds nothing when the browser can't tell", async () => {
    card(() => Promise.reject(new TypeError("webrtc")));
    expect([...(await cardProfiles())]).toEqual([]);
    vi.stubGlobal("navigator", {});
    expect([...(await cardProfiles())]).toEqual([]);
  });
});

describe("CardWatch", () => {
  const brokenAfter = (
    change: Partial<Progress>,
    { sent = 0, captured = 15, seconds = 6 } = {},
  ) => {
    const watch = new CardWatch();
    const now = {
      ...progress(new Map()),
      at: 0,
      h264: true,
      onCard: true,
      bitrate: 5e6,
      ...change,
    };
    for (let i = 0; i < seconds * 4; i++) {
      if (watch.broken({ ...now })) return now.at;
      now.at += 250;
      now.encoded += sent;
      now.captured += captured;
    }
    return null;
  };

  it("is fine while the card encodes", () => {
    expect(brokenAfter({}, { sent: 15 })).toBeNull();
    expect(brokenAfter({ onCard: null }, { sent: 15 })).toBeNull();
  });

  it("notices H.264 on the processor", () => {
    expect(brokenAfter({ onCard: false }, { sent: 15 })).toBe(1000);
  });

  it("notices a card that stops sending", () => {
    expect(brokenAfter({})).toBe(3000);
  });

  it("doesn't blame the card for a still screen, a dead network or VP8", () => {
    expect(brokenAfter({}, { captured: 0 })).toBeNull();
    expect(brokenAfter({ bitrate: 1e5 })).toBeNull();
    expect(brokenAfter({ h264: false, onCard: false })).toBeNull();
  });
});
