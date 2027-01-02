import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DirectLink } from "./directLink";

class FakeChannel {
  readyState = "connecting";
  sent: string[] = [];
  onopen?: () => void;
  onclose?: () => void;
  onmessage?: (e: { data: string }) => void;
  send(data: string) {
    this.sent.push(data);
  }
}

class FakePc {
  static all: FakePc[] = [];
  connectionState = "new";
  iceGatheringState = "complete";
  localDescription: { type: string; sdp: string } | null = null;
  remote: string[] = [];
  closed = false;
  channel = new FakeChannel();
  onconnectionstatechange?: () => void;
  private readonly transceivers: unknown[] = [];

  constructor() {
    FakePc.all.push(this);
  }
  createDataChannel(_label: string, { id }: { id: number }) {
    return id === 0 ? this.channel : new FakeChannel();
  }
  addTransceiver(kind: string) {
    const t = { direction: "", sender: {}, receiver: { track: { kind } } };
    this.transceivers.push(t);
    return t;
  }
  getTransceivers() {
    return this.transceivers;
  }
  createOffer() {
    return Promise.resolve({ sdp: "v=0" });
  }
  createAnswer() {
    return this.createOffer();
  }
  setLocalDescription(d: { type: string; sdp: string }) {
    this.localDescription = d;
    return Promise.resolve();
  }
  setRemoteDescription({ type, sdp }: { type: string; sdp: string }) {
    this.remote.push(sdp);
    if (type === "offer") for (const k of ["audio", "video", "audio"]) this.addTransceiver(k);
    return Promise.resolve();
  }
  close() {
    this.closed = true;
  }
  up() {
    this.connectionState = "connected";
    this.channel.readyState = "open";
    this.channel.onopen?.();
  }
}

const pcs = FakePc.all;
const last = () => {
  const pc = pcs.at(-1);
  if (!pc) throw new Error("no connection");
  return pc;
};
const hear = (data: string) => last().channel.onmessage?.({ data });

function setup(offering: boolean) {
  const signal = vi.fn(() => Promise.resolve());
  const changed = vi.fn();
  return {
    link: new DirectLink(1n, offering, undefined, {
      signal,
      changed,
      track: vi.fn(),
      tested: vi.fn(),
    }),
    signal,
    changed,
  };
}

describe("DirectLink", () => {
  beforeEach(() => {
    pcs.length = 0;
    vi.useFakeTimers();
    vi.stubGlobal("window", globalThis);
    vi.stubGlobal("RTCPeerConnection", FakePc);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("is live only once the other side is heard", async () => {
    const { link, signal } = setup(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(signal).toHaveBeenCalledWith(1, "offer", "v=0");
    await link.receive(1, "answer", "answer");
    last().up();
    expect(link.state).toBe("connecting");
    hear("0");
    expect(link.state).toBe("live");
    expect(link.receiving).toBe(false);
    hear("1");
    expect(link.receiving).toBe(true);
    link.close();
  });

  it("leaves a silent link and returns when it is heard again", () => {
    const { link, changed } = setup(true);
    last().up();
    hear("1");
    changed.mockClear();
    vi.advanceTimersByTime(3_000);
    expect(link.state).toBe("connecting");
    expect(changed).toHaveBeenCalledTimes(1);
    expect(last().channel.sent.at(-1)).toBe("0");
    hear("1");
    expect(link.state).toBe("live");
    expect(pcs).toHaveLength(1);
    link.close();
  });

  it("tries again, then gives up", async () => {
    const { link, signal } = setup(true);
    await vi.advanceTimersByTimeAsync(39_000);
    expect(pcs.length).toBeGreaterThan(2);
    expect(signal).toHaveBeenLastCalledWith(pcs.length, "offer", "v=0");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(link.state).toBe("failed");
    const tried = pcs.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(pcs).toHaveLength(tried);
    expect(pcs.every((pc) => pc.closed)).toBe(true);
  });

  it("gives the connection its full time after a slow answer", async () => {
    const { link } = setup(true);
    await vi.advanceTimersByTimeAsync(9_000);
    await link.receive(1, "answer", "answer");
    await vi.advanceTimersByTimeAsync(9_000);
    expect(pcs).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(pcs).toHaveLength(2);
    link.close();
  });

  it("ignores answers to an older try and repeated answers", async () => {
    const { link } = setup(true);
    await vi.advanceTimersByTimeAsync(10_000);
    await link.receive(1, "answer", "old");
    await link.receive(2, "answer", "new");
    await link.receive(2, "answer", "new");
    expect(last().remote).toEqual(["new"]);
    link.close();
  });

  it("answers each new offer once and never offers itself", async () => {
    const { link, signal } = setup(false);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(pcs).toHaveLength(0);
    await link.receive(2, "offer", "a");
    await link.receive(2, "offer", "a");
    await link.receive(1, "offer", "late");
    expect(signal.mock.calls).toEqual([[2, "answer", "v=0"]]);
    expect(pcs).toHaveLength(1);
    await link.receive(3, "offer", "b");
    expect(pcs.map((pc) => pc.closed)).toEqual([true, false]);
    link.close();
    expect(last().closed).toBe(true);
  });
});
