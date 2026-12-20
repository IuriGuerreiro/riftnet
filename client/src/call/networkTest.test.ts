import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NetworkTest, type NetworkTestState, rate } from "./networkTest";

class Channel {
  readyState = "open";
  bufferedAmount = 0;
  onmessage?: (e: { data: unknown }) => void;
  peer?: Channel;
  private seen = 0;
  constructor(
    private readonly delay: number,
    private readonly passes: (n: number) => boolean,
  ) {}
  send(data: string | ArrayBuffer | ArrayBufferView<ArrayBuffer>) {
    if (!this.passes(this.seen++)) return;
    const copy =
      typeof data === "string" ? data : (ArrayBuffer.isView(data) ? data.buffer : data).slice(0);
    setTimeout(() => this.peer?.onmessage?.({ data: copy }), this.delay);
  }
}

class Lane {
  static all: Lane[] = [];
  static passes: (n: number) => boolean = () => true;
  iceGatheringState = "complete";
  localDescription: { sdp: string } | null = null;
  closed = false;
  readonly channel = new Channel(20, (n) => Lane.passes(n));
  constructor() {
    this.channel.readyState = "connecting";
    this.localDescription = { sdp: String(Lane.all.push(this) - 1) };
  }
  createDataChannel() {
    return this.channel;
  }
  setLocalDescription() {
    return Promise.resolve();
  }
  setRemoteDescription({ type, sdp }: { type: string; sdp: string }) {
    const peer = Lane.all[Number(sdp)];
    this.channel.peer = peer?.channel;
    if (type === "answer" && peer) peer.channel.readyState = this.channel.readyState = "open";
    return Promise.resolve();
  }
  close() {
    this.closed = true;
    this.channel.readyState = "closed";
  }
}

function pair(passesA: (n: number) => boolean = () => true, delay = 20) {
  const states: NetworkTestState[][] = [[], []];
  const sides = [0, 1].map((side) => {
    const control = new Channel(delay, () => true);
    const data = new Channel(delay, side === 0 ? passesA : () => true);
    const pc = {
      createDataChannel: (_: string, { id }: { id: number }) => (id === 1 ? control : data),
    };
    const test = new NetworkTest(
      pc as unknown as RTCPeerConnection,
      side === 0,
      undefined,
      () => {},
      (state) => states[side]?.push(state),
    );
    return { control, data, test };
  });
  const [a, b] = sides;
  if (!a || !b) throw new Error("no sides");
  a.control.peer = b.control;
  b.control.peer = a.control;
  a.data.peer = b.data;
  b.data.peer = a.data;
  return { a, b, states };
}

const result = (states: NetworkTestState[] | undefined) => {
  const last = states?.at(-1);
  if (last?.step !== "done") throw new Error(`no result: ${last?.step}`);
  return last.result;
};

describe("NetworkTest", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("window", globalThis);
    vi.stubGlobal("RTCPeerConnection", Lane);
    Lane.all.length = 0;
    Lane.passes = () => true;
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("gives both sides the same result from their own point of view", async () => {
    const { a, states } = pair((n) => n % 10 !== 0);
    void a.test.start();
    await vi.advanceTimersByTimeAsync(4_000);
    expect(states[0]?.at(-1)).toEqual({ step: "running" });
    await vi.advanceTimersByTimeAsync(8_000);
    expect(Lane.all.every((lane) => lane.closed)).toBe(true);
    const mine = result(states[0]);
    expect(mine.rtt).toBe(40);
    expect(mine.up.lost).toBeCloseTo(10);
    expect(mine.down.lost).toBe(0);
    expect(mine.up.mbps).toBeGreaterThan(47);
    expect(mine.down.mbps).toBeGreaterThan(47);
    expect(result(states[1])).toEqual({ rtt: mine.rtt, up: mine.down, down: mine.up });
  });

  it("measures what arrives, not what was sent", async () => {
    Lane.passes = (n) => n % 4 === 0;
    const { a, states } = pair();
    void a.test.start();
    await vi.advanceTimersByTimeAsync(12_000);
    expect(result(states[0]).up.mbps).toBeGreaterThan(11);
    expect(result(states[0]).up.mbps).toBeLessThan(14);
  });

  it("runs once when both people start it together, and can run again", async () => {
    const { a, b, states } = pair();
    void a.test.start();
    void b.test.start();
    await vi.advanceTimersByTimeAsync(12_000);
    expect(result(states[0]).up.lost).toBe(0);
    expect(result(states[1]).up.lost).toBe(0);
    void b.test.start();
    await vi.advanceTimersByTimeAsync(12_000);
    expect(states[0]?.filter((s) => s.step === "done")).toHaveLength(2);
  });

  it("fails when the other side never answers, and ignores bad messages", async () => {
    const { a, b, states } = pair();
    b.control.peer = undefined;
    void a.test.start();
    a.control.onmessage?.({ data: "{" });
    a.control.onmessage?.({ data: '{"t":"uploaded","mbps":"fast"}' });
    a.control.onmessage?.({ data: "null" });
    await vi.advanceTimersByTimeAsync(25_000);
    expect(states[0]?.at(-1)).toEqual({ step: "failed" });
  });

  it("can be cancelled, but keeps a finished result", async () => {
    const { a, b, states } = pair();
    void a.test.start();
    await vi.advanceTimersByTimeAsync(3_000);
    a.test.cancel();
    b.test.cancel();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(states.map((s) => s.at(-1))).toEqual([{ step: "idle" }, { step: "idle" }]);
    void a.test.start();
    await vi.advanceTimersByTimeAsync(12_000);
    a.test.cancel();
    expect(states[0]?.at(-1)?.step).toBe("done");
  });

  it("stops sending when the link closes", async () => {
    const { a, states } = pair();
    void a.test.start();
    await vi.advanceTimersByTimeAsync(1_000);
    a.test.close();
    expect(Lane.all.slice(0, 4).every((lane) => lane.closed)).toBe(true);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(states[0]?.at(-1)).toEqual({ step: "idle" });
    expect(states[1]?.at(-1)).toEqual({ step: "failed" });
  });
});

describe("rate", () => {
  it("needs speed, low loss and low delay", () => {
    expect(rate({ mbps: 12, lost: 1 }, 100)).toBe("good");
    expect(rate({ mbps: 11, lost: 0 }, 20)).toBe("risky");
    expect(rate({ mbps: 50, lost: 2 }, 20)).toBe("risky");
    expect(rate({ mbps: 50, lost: 0 }, 150)).toBe("risky");
    expect(rate({ mbps: 4, lost: 0 }, 20)).toBe("weak");
    expect(rate({ mbps: 50, lost: 6 }, 20)).toBe("weak");
    expect(rate({ mbps: 50, lost: 0 }, 300)).toBe("weak");
  });
});
