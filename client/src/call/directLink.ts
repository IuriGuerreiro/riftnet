import { gathered, type Slot, slotKind, SLOTS, tuneAudio } from "./directSdp";
import { sendHeadersFirst } from "./linuxEncoder";
import { NetworkTest, type NetworkTestState } from "./networkTest";

export type DirectState = "off" | "connecting" | "live" | "failed";
export type SdpKind = "offer" | "answer";

const ATTEMPT_MS = 10_000;
const RESTART_MS = 1_000;
const GIVE_UP_MS = 40_000;
const BEAT_MS = 500;
// INVARIANT: hidden tabs run timers once a second, so this must cover at least two late beats.
const SILENT_MS = 2_500;

interface Handlers {
  signal: (attempt: number, kind: SdpKind, sdp: string) => Promise<void>;
  track: (slot: Slot, track: MediaStreamTrack) => void;
  changed: () => void;
  configureVideo?: (video: RTCRtpTransceiver) => Promise<void>;
  tested: (state: NetworkTestState) => void;
}

export class DirectLink {
  state: DirectState = "connecting";
  pc: RTCPeerConnection | null = null;
  senders: Partial<Record<Slot, RTCRtpSender>> = {};
  private channel: RTCDataChannel | null = null;
  private test: NetworkTest | null = null;
  private peerSends = false;
  private attempt = 0;
  private answered = 0;
  private heardAt = -Infinity;
  private beat = 0;
  private attemptTimer = 0;
  private giveUpTimer = 0;

  constructor(
    readonly requestId: bigint,
    private readonly offering: boolean,
    private readonly stun: string | undefined,
    private readonly on: Handlers,
  ) {
    this.waiting();
    if (offering) void this.offer();
  }

  get live() {
    return this.state === "live";
  }

  get receiving() {
    return this.live && this.peerSends;
  }

  testNetwork() {
    if (!this.live) return;
    this.test?.start().catch((e: unknown) => console.warn("network test", e));
  }

  cancelNetworkTest() {
    this.test?.cancel();
  }

  async receive(attempt: number, kind: SdpKind, sdp: string) {
    try {
      if (kind === "answer") {
        if (!this.offering || attempt !== this.attempt || attempt === this.answered) return;
        this.answered = attempt;
        this.retryIn(ATTEMPT_MS);
        await this.pc?.setRemoteDescription({ type: "answer", sdp });
        return;
      }
      if (this.offering || attempt <= this.attempt) return;
      this.attempt = attempt;
      const pc = this.open();
      await pc.setRemoteDescription({ type: "offer", sdp });
      if (this.pc !== pc) return;
      const transceivers = pc.getTransceivers();
      for (const t of transceivers) t.direction = "sendrecv";
      this.bind(transceivers);
      await this.describe(pc, "answer");
    } catch (e) {
      console.warn("direct link", e);
    }
  }

  close() {
    this.state = "off";
    window.clearTimeout(this.attemptTimer);
    window.clearTimeout(this.giveUpTimer);
    this.drop();
  }

  private async offer() {
    this.attempt++;
    this.retryIn(ATTEMPT_MS);
    const pc = this.open();
    this.bind(SLOTS.map((slot) => pc.addTransceiver(slotKind(slot), { direction: "sendrecv" })));
    try {
      await this.describe(pc, "offer");
    } catch (e) {
      console.warn("direct link", e);
    }
  }

  private async describe(pc: RTCPeerConnection, kind: SdpKind) {
    const attempt = this.attempt;
    const video = pc.getTransceivers().find((t) => t.receiver.track.kind === "video");
    if (video && this.on.configureVideo) await this.on.configureVideo(video);
    if (this.pc !== pc) return;
    const made = kind === "offer" ? await pc.createOffer() : await pc.createAnswer();
    if (this.pc !== pc) return;
    await pc.setLocalDescription({ type: kind, sdp: tuneAudio(made.sdp ?? "") });
    await gathered(pc);
    const sdp = pc.localDescription?.sdp;
    if (this.pc === pc && sdp) await this.on.signal(attempt, kind, sdp);
  }

  private open() {
    this.drop();
    this.demote();
    const pc = new RTCPeerConnection({
      iceServers: this.stun ? [{ urls: this.stun }] : [],
      bundlePolicy: "max-bundle",
    });
    const channel = pc.createDataChannel("link", {
      negotiated: true,
      id: 0,
      ordered: false,
      maxRetransmits: 0,
    });
    this.pc = pc;
    this.channel = channel;
    this.test = new NetworkTest(
      pc,
      this.offering,
      this.stun,
      () => {
        if (this.pc === pc) this.heardAt = performance.now();
      },
      (state) => this.on.tested(state),
    );
    const check = () => {
      if (this.pc === pc) this.check();
    };
    pc.onconnectionstatechange = check;
    channel.onopen = () => {
      if (this.pc === pc) this.announce();
    };
    channel.onclose = check;
    channel.onmessage = (e: MessageEvent<unknown>) => {
      if (this.pc !== pc) return;
      this.heardAt = performance.now();
      const sends = e.data === "1";
      const switched = sends !== this.peerSends;
      this.peerSends = sends;
      this.check();
      if (switched) this.on.changed();
    };
    this.beat = window.setInterval(() => {
      this.announce();
      this.check();
    }, BEAT_MS);
    return pc;
  }

  private bind(transceivers: RTCRtpTransceiver[]) {
    for (const [index, slot] of SLOTS.entries()) {
      const t = transceivers[index];
      if (t?.receiver.track.kind !== slotKind(slot)) throw new Error("unexpected media layout");
      if (slot === "video") sendHeadersFirst(t.sender);
      this.senders[slot] = t.sender;
      this.on.track(slot, t.receiver.track);
    }
  }

  private check() {
    const up =
      this.pc?.connectionState === "connected" &&
      this.channel?.readyState === "open" &&
      performance.now() - this.heardAt < SILENT_MS;
    if (up) {
      if (this.live) return;
      window.clearTimeout(this.attemptTimer);
      window.clearTimeout(this.giveUpTimer);
      this.state = "live";
      this.announce();
      this.on.changed();
      return;
    }
    this.demote();
    const ended = this.pc?.connectionState === "failed" || this.channel?.readyState === "closed";
    if (!ended) return;
    this.drop();
    this.retryIn(RESTART_MS);
  }

  private demote() {
    if (!this.live) return;
    this.state = "connecting";
    this.waiting();
    this.retryIn(ATTEMPT_MS);
    this.announce();
    this.on.changed();
  }

  private announce() {
    if (this.channel?.readyState === "open") this.channel.send(this.live ? "1" : "0");
  }

  private waiting() {
    window.clearTimeout(this.giveUpTimer);
    this.giveUpTimer = window.setTimeout(() => {
      window.clearTimeout(this.attemptTimer);
      this.state = "failed";
      this.drop();
      this.on.changed();
    }, GIVE_UP_MS);
  }

  private retryIn(ms: number) {
    if (!this.offering) return;
    window.clearTimeout(this.attemptTimer);
    this.attemptTimer = window.setTimeout(() => void this.offer(), ms);
  }

  private drop() {
    const { pc } = this;
    this.test?.close();
    this.pc = this.channel = this.test = null;
    this.senders = {};
    this.peerSends = false;
    this.heardAt = -Infinity;
    window.clearInterval(this.beat);
    pc?.close();
  }
}
