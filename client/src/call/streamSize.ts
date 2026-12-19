import { qualities, type Quality } from "./streamQuality";

const SIZES = [640 * 360, 1280 * 720, 1920 * 1080, 2560 * 1440];
const FRAMES = 5;
const MEDIUM_BITRATE = 2_500_000;
const FULL_BITRATE = 5_000_000;
const EASY = 0.4;
const HARD = 0.7;
const BLURRY = 0.78;
const QUEUED_S = 0.15;
const STRUGGLE_MS = 2_500;
const H264_SETTLE_MS = 1_000;
const H264_MEDIUM_BITRATE = 1_600_000;
const WINDOW_MS = 1_500;
const MOVING_FPS = 15;
const HOLD_MS = 5_000;
const MAX_HOLD_MS = 20_000;
const MAX_QP: Record<string, number> = { "video/VP8": 127, "video/H264": 51 };

export interface Progress {
  at: number;
  captured: number;
  source?: { width: number; height: number };
  encoded: number;
  encodeTime: number;
  qp: number;
  maxQp: number;
  packets: number;
  sendDelay: number;
  bitrate: number;
  h264: boolean;
  onCard: boolean | null;
  encoder: string;
}

export function scaleFor({ width = 1920, height = 1080 }: MediaTrackSettings, size: number) {
  if (width <= 0 || height <= 0) return 1;
  const scale = Math.max(1, Math.sqrt((width * height) / (SIZES[size] ?? Infinity)));
  if (scale === 1 || height < 360) return 1;

  // WARN: Chromium can switch to software for odd dimensions or heights below 360.
  const start = Math.max(width / scale, (width * 360) / height);
  for (let w = Math.ceil(start / 2 - 1e-8) * 2; w < width; w += 2) {
    const factor = width / w;
    const h = height / factor;
    if (Number.isInteger(h) && h % 2 === 0 && width / factor === w) return factor;
    const padded = width / (w + 0.1);
    const output = height / padded;
    if (Math.floor(output) % 2 === 0 && Math.round(output) === Math.floor(output)) return padded;
  }
  return 1;
}

export class SizePicker {
  size = 0;
  private history: Progress[] = [];
  private changedAt = 0;
  private hold = HOLD_MS;
  private holdUntil = 0;
  private strugglingSince: number | null = null;

  private readonly full: number;
  private readonly rate: number;

  constructor(quality: Quality = "1080p60") {
    this.full = qualities[quality].height === 1440 ? 3 : 2;
    this.rate = qualities[quality].framerate / 60;
  }

  private sizeFor(bitrate: number) {
    const normalized = bitrate / this.rate;
    if (normalized >= 9_000_000) return this.full;
    if (normalized >= FULL_BITRATE) return 2;
    return normalized >= MEDIUM_BITRATE ? 1 : 0;
  }

  next(now: Progress) {
    const size = this.struggling(now) || this.choking(now) ? this.shrink(now) : this.grow(now);
    if (size !== this.size) {
      this.size = size;
      this.changedAt = now.at;
      this.history = [];
      this.strugglingSince = null;
    }
    this.history.push(now);
    while ((this.history[2]?.at ?? Infinity) <= now.at - WINDOW_MS) this.history.splice(1, 1);
    return size;
  }

  // INVARIANT: a graphics card blurs frames or queues packets instead of dropping frames. Some Intel cards hide the blur, so check both.
  private struggling(now: Progress) {
    const before = this.history.at(-1);
    if (!now.h264 || !before || this.size === 0) {
      this.strugglingSince = null;
      return false;
    }
    const frames = now.encoded - before.encoded;
    const packets = now.packets - before.packets;
    if (frames <= 0 && packets <= 0) return false;
    const blurry =
      this.size > this.sizeFor(now.bitrate) &&
      frames > 0 &&
      (now.qp - before.qp) / frames >= BLURRY * now.maxQp;
    const queued = packets > 0 && (now.sendDelay - before.sendDelay) / packets >= QUEUED_S;
    if (blurry || queued) this.strugglingSince ??= now.at;
    else this.strugglingSince = null;
    return this.strugglingSince !== null && now.at - this.strugglingSince >= STRUGGLE_MS;
  }

  private choking(now: Progress) {
    const then = this.history.findLast((p) => now.at - p.at >= WINDOW_MS);
    if (!then || this.size === 0) return false;
    const captured = now.captured - then.captured;
    const sent = now.encoded - then.encoded;
    if (captured < (MOVING_FPS * (now.at - then.at)) / 1000 || sent >= captured / 3) return false;
    return sent === 0 || (now.qp - then.qp) / sent >= HARD * now.maxQp;
  }

  private shrink(now: Progress) {
    if (now.at - this.changedAt > MAX_HOLD_MS) this.hold = HOLD_MS;
    this.holdUntil = now.at + this.hold;
    this.hold = Math.min(this.hold * 2, MAX_HOLD_MS);
    return now.bitrate < (now.h264 ? H264_MEDIUM_BITRATE : MEDIUM_BITRATE) ? 0 : this.size - 1;
  }

  private grow(now: Progress) {
    const first = this.history[0];
    const before = this.history.at(-1);
    if (!first || !before) return this.size;
    const sent = now.encoded - first.encoded;
    const recent = now.encoded - before.encoded;
    if (sent <= 0) return this.size;
    if (recent === 0) return now.captured === before.captured ? this.full : this.size;
    if (sent < FRAMES || now.at < this.holdUntil) return this.size;
    if (now.h264 && now.at - first.at < H264_SETTLE_MS) return this.size;
    const fits = this.sizeFor(now.bitrate);
    if (fits === this.full) return this.full;
    const easy = (now.qp - before.qp) / recent <= EASY * now.maxQp;
    return Math.min(this.full, Math.max(this.size + (easy ? 1 : 0), fits));
  }
}

interface Stat {
  type: string;
  frames?: number;
  width?: number;
  height?: number;
  framesEncoded?: number;
  totalEncodeTime?: number;
  qpSum?: number;
  packetsSent?: number;
  totalPacketSendDelay?: number;
  availableOutgoingBitrate?: number;
  codecId?: string;
  mimeType?: string;
  powerEfficientEncoder?: boolean;
  encoderImplementation?: string;
}

export function progress(report: ReadonlyMap<string, unknown> | RTCStatsReport): Progress {
  const now: Progress = {
    at: performance.now(),
    captured: 0,
    encoded: 0,
    encodeTime: 0,
    qp: 0,
    maxQp: 255,
    packets: 0,
    sendDelay: 0,
    bitrate: 0,
    h264: false,
    onCard: null,
    encoder: "",
  };
  const codecs = new Map<string, string>();
  let codec = "";
  report.forEach((s: Stat, id) => {
    if (s.type === "outbound-rtp") {
      now.encoded = s.framesEncoded ?? 0;
      now.encodeTime = s.totalEncodeTime ?? 0;
      now.qp = s.qpSum ?? 0;
      now.packets = s.packetsSent ?? 0;
      now.sendDelay = s.totalPacketSendDelay ?? 0;
      now.onCard = s.powerEfficientEncoder ?? null;
      now.encoder = s.encoderImplementation ?? "";
      codec = s.codecId ?? "";
    }
    if (s.type === "media-source") {
      now.captured = s.frames ?? 0;
      if (s.width && s.height) now.source = { width: s.width, height: s.height };
    }
    if (s.type === "codec") codecs.set(id, s.mimeType ?? "");
    if (s.type === "candidate-pair")
      now.bitrate = Math.max(now.bitrate, s.availableOutgoingBitrate ?? 0);
  });
  const format = codecs.get(codec) ?? "";
  now.maxQp = MAX_QP[format] ?? 255;
  now.h264 = format === "video/H264";
  return now;
}
