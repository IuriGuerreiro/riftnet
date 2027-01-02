import { gathered } from "./directSdp";

export type Rating = "good" | "risky" | "weak";
export interface Direction {
  mbps: number;
  lost: number;
}
export interface NetworkResult {
  rtt: number;
  up: Direction;
  down: Direction;
}
export type NetworkTestState =
  { step: "idle" | "running" | "failed" } | { step: "done"; result: NetworkResult };

export const MAX_MBPS = 50;
// INVARIANT: unlike video, a data channel slows down after any loss, so use several and score their best moment.
const LANES = 4;
const LANES_OPEN_MS = 3_000;
const PROBES = 200;
const PROBE_EVERY_MS = 10;
const SETTLE_MS = 500;
const WINDOW_MS = 2_000;
const BURST_MS = 2_200;
const SLICE_MS = 100;
const BEST_SLICES = 3;
const GIVE_UP_MS = 25_000;
const BULK_BYTES = 1_100;
const PROBE_BYTES = 100;
const HIGH_WATER = 128 * 1024;

const PROBE = 1;
const ECHO = 2;

type Message =
  | { t: "start" | "ready"; sdps: string[] }
  | { t: "download" }
  | { t: "uploaded"; mbps: number; probes: number }
  | { t: "result"; result: NetworkResult };

export function rate({ mbps, lost }: Direction, rtt: number): Rating {
  if (mbps < 5 || lost > 5 || rtt > 250) return "weak";
  return mbps >= 12 && lost <= 1 && rtt <= 100 ? "good" : "risky";
}

export class NetworkTest {
  private role: "none" | "lead" | "follow" = "none";
  private readonly control: RTCDataChannel;
  private readonly data: RTCDataChannel;
  private timers: number[] = [];
  private probesHeard = 0;
  private rtts: number[] = [];
  private up: Direction = { mbps: 0, lost: 0 };
  private bulkSince: number | null = null;
  private slices: number[] = [];
  private lanes: { pc: RTCPeerConnection; channel: RTCDataChannel }[] = [];

  constructor(
    pc: RTCPeerConnection,
    private readonly offering: boolean,
    private readonly stun: string | undefined,
    private readonly heard: () => void,
    private readonly report: (state: NetworkTestState) => void,
  ) {
    this.control = pc.createDataChannel("test", { negotiated: true, id: 1 });
    this.data = pc.createDataChannel("test-data", {
      negotiated: true,
      id: 2,
      ordered: false,
      maxRetransmits: 0,
    });
    this.data.binaryType = "arraybuffer";
    this.control.onmessage = (e: MessageEvent<unknown>) => {
      this.heard();
      const message = parse(e.data);
      if (message)
        this.handle(message).catch((error: unknown) => console.warn("network test", error));
    };
    this.data.onmessage = (e: MessageEvent<unknown>) => {
      this.heard();
      if (e.data instanceof ArrayBuffer && this.role !== "none") this.receive(e.data);
    };
  }

  async start() {
    if (this.role !== "none" || this.control.readyState !== "open") return;
    this.begin("lead");
    const sdps = await this.describeLanes();
    if (sdps) this.tell({ t: "start", sdps });
  }

  cancel() {
    if (this.role !== "none") this.close();
  }

  close() {
    this.stop();
    this.report({ step: "idle" });
  }

  private begin(role: "lead" | "follow") {
    this.stop();
    this.role = role;
    this.probesHeard = 0;
    this.rtts = [];
    this.after(GIVE_UP_MS, () => {
      this.stop();
      this.report({ step: "failed" });
    });
    this.report({ step: "running" });
    this.lanes = Array.from({ length: LANES }, () => this.openLane());
  }

  private openLane() {
    const pc = new RTCPeerConnection({ iceServers: this.stun ? [{ urls: this.stun }] : [] });
    const channel = pc.createDataChannel("lane", {
      negotiated: true,
      id: 0,
      ordered: false,
      maxRetransmits: 0,
    });
    channel.binaryType = "arraybuffer";
    channel.bufferedAmountLowThreshold = HIGH_WATER / 2;
    channel.onmessage = (e: MessageEvent<unknown>) => {
      this.heard();
      if (e.data instanceof ArrayBuffer && this.role !== "none") this.count(e.data.byteLength);
    };
    return { pc, channel };
  }

  private async describeLanes(offers?: string[]) {
    const { lanes } = this;
    const sdps = await Promise.all(
      lanes.map(async ({ pc }, index) => {
        if (offers) await pc.setRemoteDescription({ type: "offer", sdp: offers[index] });
        await pc.setLocalDescription();
        await gathered(pc);
        return pc.localDescription?.sdp ?? "";
      }),
    );
    return this.lanes === lanes ? sdps : null;
  }

  private async connectLanes(answers: string[]) {
    const { lanes } = this;
    await Promise.all(
      lanes.map(({ pc }, index) =>
        pc.setRemoteDescription({ type: "answer", sdp: answers[index] }),
      ),
    );
    if (this.lanes !== lanes) return;
    const started = performance.now();
    const wait = () => {
      const open = lanes.filter(({ channel }) => channel.readyState === "open").length;
      const late = performance.now() - started > LANES_OPEN_MS;
      if (open === LANES || (late && open > 0)) this.probe();
      else this.after(50, wait);
    };
    wait();
  }

  private stop() {
    this.role = "none";
    for (const timer of this.timers) window.clearTimeout(timer);
    this.timers = [];
    for (const { pc } of this.lanes) pc.close();
    this.lanes = [];
    this.bulkSince = null;
    this.slices = [];
  }

  private async handle(message: Message) {
    if (message.t === "start") {
      // INVARIANT: when both start at once, exactly one side may keep the lead.
      if (this.role === "lead" && this.offering) return;
      this.begin("follow");
      const sdps = await this.describeLanes(message.sdps);
      if (sdps) this.tell({ t: "ready", sdps });
      return;
    }
    if (this.role === "lead") {
      if (message.t === "ready") await this.connectLanes(message.sdps);
      if (message.t === "uploaded") {
        const { mbps, probes } = message;
        this.up = { mbps, lost: percentLost(probes, PROBES) };
        this.probesHeard = probes;
        this.tell({ t: "download" });
      }
    } else if (this.role === "follow") {
      if (message.t === "download") this.burst();
      if (message.t === "result") this.finish(message.result);
    }
  }

  private receive(buffer: ArrayBuffer) {
    const view = new DataView(buffer);
    if (buffer.byteLength < PROBE_BYTES) return;
    const kind = view.getUint8(0);
    if (kind === PROBE && this.role === "follow") {
      this.probesHeard++;
      view.setUint8(0, ECHO);
      if (this.data.readyState === "open") this.data.send(buffer);
    } else if (kind === ECHO && this.role === "lead") {
      this.rtts.push(performance.now() - view.getFloat64(1));
    }
  }

  private count(bytes: number) {
    const now = performance.now();
    if (this.bulkSince === null) {
      this.bulkSince = now;
      this.after(WINDOW_MS, () => this.measured());
    }
    const slice = Math.floor((now - this.bulkSince) / SLICE_MS);
    this.slices[slice] = (this.slices[slice] ?? 0) + bytes;
  }

  private measured() {
    const mbps = fastest(this.slices);
    if (this.role === "follow") {
      this.tell({ t: "uploaded", mbps, probes: this.probesHeard });
      return;
    }
    const { up } = this;
    const down = { mbps, lost: percentLost(this.rtts.length, this.probesHeard) };
    const rtt = this.rtts.toSorted((a, b) => a - b)[this.rtts.length >> 1];
    if (rtt === undefined) return;
    this.tell({ t: "result", result: { rtt, up: down, down: up } });
    this.finish({ rtt, up, down });
  }

  private finish(result: NetworkResult) {
    this.stop();
    this.report({ step: "done", result });
  }

  private probe() {
    const packet = new DataView(new ArrayBuffer(PROBE_BYTES));
    packet.setUint8(0, PROBE);
    const started = performance.now();
    let sent = 0;
    const tick = () => {
      const now = performance.now();
      const due = Math.min(PROBES, Math.floor((now - started) / PROBE_EVERY_MS));
      packet.setFloat64(1, now);
      for (; sent < due; sent++) if (this.data.readyState === "open") this.data.send(packet);
      if (sent < PROBES) this.after(PROBE_EVERY_MS, tick);
      else this.after(SETTLE_MS, () => this.burst());
    };
    tick();
  }

  private burst() {
    const packet = new Uint8Array(BULK_BYTES);
    const channels = this.lanes.map(({ channel }) => channel);
    const started = performance.now();
    let sent = 0;
    const pump = () => {
      const due = ((performance.now() - started) * MAX_MBPS * 1000) / 8;
      for (;;) {
        const free = channels.filter(
          (c) => c.readyState === "open" && c.bufferedAmount < HIGH_WATER,
        );
        if (!free.length) return;
        for (const channel of free) {
          if (sent >= due) return;
          channel.send(packet);
          sent += BULK_BYTES;
        }
      }
    };
    const tick = () => {
      const running = performance.now() - started < BURST_MS;
      for (const channel of channels) channel.onbufferedamountlow = running ? pump : null;
      if (!running) return;
      pump();
      this.after(PROBE_EVERY_MS, tick);
    };
    tick();
  }

  private tell(message: Message) {
    if (this.control.readyState === "open") this.control.send(JSON.stringify(message));
  }

  private after(ms: number, run: () => void) {
    this.timers.push(window.setTimeout(run, ms));
  }
}

function fastest(slices: number[]) {
  let best = 0;
  for (let from = 0; from < slices.length; from++) {
    let bytes = 0;
    for (let i = from; i < from + BEST_SLICES; i++) bytes += slices[i] ?? 0;
    best = Math.max(best, bytes);
  }
  return Math.min(MAX_MBPS, (best * 8) / (BEST_SLICES * SLICE_MS) / 1000);
}

function percentLost(arrived: number, sent: number) {
  return sent > 0 ? Math.max(0, 100 - (arrived / sent) * 100) : 100;
}

const amount = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;

function direction(value: unknown): value is Direction {
  const d = value as Partial<Direction> | null;
  return typeof d === "object" && amount(d?.mbps) && amount(d.lost);
}

function parse(data: unknown): Message | null {
  if (typeof data !== "string") return null;
  let m: Record<string, unknown> | null;
  try {
    m = JSON.parse(data) as Record<string, unknown> | null;
  } catch {
    return null;
  }
  switch (m?.t) {
    case "start":
    case "ready":
      return Array.isArray(m.sdps) &&
        m.sdps.length === LANES &&
        m.sdps.every((sdp) => typeof sdp === "string")
        ? { t: m.t, sdps: m.sdps }
        : null;
    case "download":
      return { t: "download" };
    case "uploaded":
      return amount(m.mbps) && amount(m.probes)
        ? { t: "uploaded", mbps: m.mbps, probes: m.probes }
        : null;
    case "result": {
      const r = m.result as Partial<NetworkResult> | undefined;
      return amount(r?.rtt) && direction(r.up) && direction(r.down)
        ? { t: "result", result: { rtt: r.rtt, up: r.up, down: r.down } }
        : null;
    }
    default:
      return null;
  }
}
