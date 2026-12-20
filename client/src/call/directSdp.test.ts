import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { gathered, stunServer, tuneAudio } from "./directSdp";

const audio = "audio 9 UDP/TLS/RTP/SAVPF 111\r\na=fmtp:111 minptime=10;useinbandfec=1\r\na=mid:x";
const video = "video 9 UDP/TLS/RTP/SAVPF 96\r\na=fmtp:96 useinbandfec=0";

describe("tuneAudio", () => {
  it("saves data on the voice, keeps the stream in stereo and leaves video alone", () => {
    const [session, voice, screen, stream] = tuneAudio(
      ["v=0", audio, video, audio].join("\r\nm="),
    ).split("\r\nm=");
    expect(session).toBe("v=0");
    expect(voice).toContain("useinbandfec=1;usedtx=1;maxaveragebitrate=64000\r\n");
    expect(screen).toBe(video);
    expect(stream).toContain("useinbandfec=1;stereo=1\r\n");
  });
});

describe("stunServer", () => {
  it("uses the media server's own address", () => {
    const line = (ip: string) => `v=0\r\na=candidate:1 1 udp 2130706431 ${ip} 7110 typ host\r\n`;
    expect(stunServer(line("203.0.113.10"))).toBe("stun:203.0.113.10:7110");
    expect(stunServer(line("2001:db8::1"))).toBe("stun:[2001:db8::1]:7110");
  });

  it("is missing without a candidate", () => {
    expect(stunServer("v=0\r\n")).toBeUndefined();
  });
});

describe("gathered", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("window", globalThis);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function gather() {
    const pc = Object.assign(new EventTarget(), { iceGatheringState: "gathering" });
    const done = vi.fn();
    void gathered(pc as unknown as RTCPeerConnection).then(done);
    const find = (type: string) =>
      pc.dispatchEvent(Object.assign(new Event("icecandidate"), { candidate: { type } }));
    return { done, find };
  }

  it("keeps going while public addresses arrive, then stops", async () => {
    const { done, find } = gather();
    for (let i = 0; i < 4; i++) {
      find("srflx");
      await vi.advanceTimersByTimeAsync(400);
    }
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(100);
    expect(done).toHaveBeenCalled();
  });

  it("waits up to four seconds without one", async () => {
    const { done, find } = gather();
    find("host");
    await vi.advanceTimersByTimeAsync(3_999);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toHaveBeenCalled();
  });
});
