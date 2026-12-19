export interface VideoStats {
  sending: boolean;
  width: number;
  height: number;
  fps: number;
  captureFps: number | null;
  mbps: number | null;
  codec: string | null;
  coder: string | null;
  hardware: boolean | null;
  limit: "cpu" | "bandwidth" | null;
}
export interface CallStats {
  rtt: number | null;
  lostIn: number | null;
  lostOut: number | null;
  video: VideoStats | null;
}

interface Stat {
  id: string;
  timestamp: number;
  type: string;
  kind?: string;
  nominated?: boolean;
  selectedCandidatePairId?: string;
  currentRoundTripTime?: number;
  packetsReceived?: number;
  packetsLost?: number;
  fractionLost?: number;
  framesPerSecond?: number;
  frameWidth?: number;
  frameHeight?: number;
  bytesSent?: number;
  bytesReceived?: number;
  mediaSourceId?: string;
  codecId?: string;
  mimeType?: string;
  encoderImplementation?: string;
  decoderImplementation?: string;
  powerEfficientEncoder?: boolean;
  powerEfficientDecoder?: boolean;
  qualityLimitationReason?: string;
}

const LOSS_SAMPLES = 10;

export class StatsReader {
  private bytes = new Map<string, { count: number; at: number }>();
  private packets: { got: number; lost: number }[] = [];

  read(report: ReadonlyMap<string, unknown> | RTCStatsReport): CallStats {
    const stats = new Map<string, Stat>();
    report.forEach((stat: Stat, id) => stats.set(id, stat));
    const all = [...stats.values()];

    const selected = all.find((s) => s.type === "transport")?.selectedCandidatePairId;
    const pair =
      stats.get(selected ?? "") ?? all.find((s) => s.type === "candidate-pair" && s.nominated);
    const seconds = pair?.currentRoundTripTime;

    const inbound = all.filter((s) => s.type === "inbound-rtp");
    const outbound = all.filter((s) => s.type === "outbound-rtp");
    const reported = all.flatMap((s) =>
      s.type === "remote-inbound-rtp" && s.fractionLost !== undefined ? [s.fractionLost] : [],
    );
    const showing = (s: Stat) => s.kind === "video" && Boolean(s.framesPerSecond);
    const video = outbound.find(showing) ?? inbound.find(showing);

    return {
      rtt: seconds === undefined ? null : Math.round(seconds * 1000),
      lostIn: this.lost(inbound),
      lostOut: reported.length ? Math.max(...reported) * 100 : null,
      video: video ? this.video(video, stats) : null,
    };
  }

  private lost(inbound: Stat[]) {
    const now = { got: 0, lost: 0 };
    for (const s of inbound) {
      now.got += s.packetsReceived ?? 0;
      now.lost += s.packetsLost ?? 0;
    }
    this.packets.push(now);
    if (this.packets.length > LOSS_SAMPLES) this.packets.shift();
    const first = this.packets[0] ?? now;
    const lost = Math.max(0, now.lost - first.lost);
    const total = now.got - first.got + lost;
    return total > 0 ? (lost / total) * 100 : null;
  }

  private video(s: Stat, stats: Map<string, Stat>): VideoStats {
    const sending = s.type === "outbound-rtp";
    const count = (sending ? s.bytesSent : s.bytesReceived) ?? 0;
    const before = this.bytes.get(s.id);
    this.bytes.set(s.id, { count, at: s.timestamp });
    const elapsed = before ? s.timestamp - before.at : 0;
    const reason = s.qualityLimitationReason;
    return {
      sending,
      width: s.frameWidth ?? 0,
      height: s.frameHeight ?? 0,
      fps: Math.round(s.framesPerSecond ?? 0),
      captureFps: rounded(stats.get(s.mediaSourceId ?? "")?.framesPerSecond),
      mbps: before && elapsed > 0 ? ((count - before.count) * 8) / elapsed / 1000 : null,
      codec: stats.get(s.codecId ?? "")?.mimeType?.replace("video/", "") ?? null,
      coder: (sending ? s.encoderImplementation : s.decoderImplementation) ?? null,
      hardware: (sending ? s.powerEfficientEncoder : s.powerEfficientDecoder) ?? null,
      limit: reason === "cpu" || reason === "bandwidth" ? reason : null,
    };
  }
}

const rounded = (value: number | undefined) => (value === undefined ? null : Math.round(value));
