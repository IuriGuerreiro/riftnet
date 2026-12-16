const SIZES = [640 * 360, 1280 * 720, Infinity];
const FULL = SIZES.length - 1;
const CHECK_MS = 250;
const FRAMES = 5;
const MEDIUM_BITRATE = 2_500_000;
const FULL_BITRATE = 5_000_000;
const EASY = 0.4;
const HARD = 0.7;
const WINDOW_MS = 1_500;
const MOVING_FPS = 15;
const HOLD_MS = 5_000;
const MAX_HOLD_MS = 20_000;
const MAX_QP: Record<string, number> = { "video/VP8": 127, "video/H264": 51 };

export interface Progress {
  at: number;
  captured: number;
  encoded: number;
  qp: number;
  maxQp: number;
  bitrate: number;
}

export function scaleFor({ width = 1920, height = 1080 }: MediaTrackSettings, size: number) {
  return Math.max(1, Math.sqrt((width * height) / (SIZES[size] ?? Infinity)));
}

export class SizePicker {
  size = 0;
  private history: Progress[] = [];
  private changedAt = 0;
  private hold = HOLD_MS;
  private holdUntil = 0;

  next(now: Progress) {
    const size = this.choking(now) ? this.shrink(now) : this.grow(now);
    if (size !== this.size) {
      this.size = size;
      this.changedAt = now.at;
      this.history = [];
    }
    this.history.push(now);
    while ((this.history[2]?.at ?? Infinity) <= now.at - WINDOW_MS) this.history.splice(1, 1);
    return size;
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
    return now.bitrate < MEDIUM_BITRATE ? 0 : this.size - 1;
  }

  private grow(now: Progress) {
    const first = this.history[0];
    const before = this.history.at(-1);
    if (!first || !before) return this.size;
    const sent = now.encoded - first.encoded;
    const recent = now.encoded - before.encoded;
    if (sent <= 0) return this.size;
    if (recent === 0) return now.captured === before.captured ? FULL : this.size;
    if (sent < FRAMES || now.at < this.holdUntil) return this.size;
    if (now.bitrate >= FULL_BITRATE) return FULL;
    const easy = (now.qp - before.qp) / recent <= EASY * now.maxQp;
    const fits = now.bitrate >= MEDIUM_BITRATE ? 1 : 0;
    return Math.min(FULL, Math.max(this.size + (easy ? 1 : 0), fits));
  }
}

// WARN: Chrome guesses a low speed for new streams. Starting at full size drops most frames.
export class StreamSize {
  private sender: RTCRtpSender | null = null;
  private track: MediaStreamTrack | null = null;
  private timer = 0;

  begin(sender: RTCRtpSender, track: MediaStreamTrack) {
    if (this.sender === sender && this.track === track) return;
    this.stop();
    this.sender = sender;
    this.track = track;
    void limit(sender, scaleFor(track.getSettings(), 0));
    this.follow(sender, track);
  }

  stop() {
    window.clearInterval(this.timer);
    this.sender = this.track = null;
  }

  private follow(sender: RTCRtpSender, track: MediaStreamTrack) {
    const picker = new SizePicker();
    let reading = false;
    const timer = window.setInterval(async () => {
      if (reading) return;
      reading = true;
      const now = await sender.getStats().then(progress, () => null);
      reading = false;
      if (!now || this.timer !== timer || this.sender !== sender || this.track !== track) return;
      const size = picker.size;
      if (picker.next(now) !== size) void limit(sender, scaleFor(track.getSettings(), picker.size));
    }, CHECK_MS);
    this.timer = timer;
  }
}

async function limit(sender: RTCRtpSender, scale: number) {
  const params = sender.getParameters();
  const encoding = params.encodings[0] ?? {};
  encoding.maxBitrate = 8_000_000;
  encoding.maxFramerate = 60;
  encoding.scaleResolutionDownBy = scale;
  params.encodings = [encoding, ...params.encodings.slice(1)];
  params.degradationPreference = "maintain-framerate";
  await sender.setParameters(params).catch((e: unknown) => console.warn("setParameters", e));
}

interface Stat {
  type: string;
  frames?: number;
  framesEncoded?: number;
  qpSum?: number;
  availableOutgoingBitrate?: number;
  codecId?: string;
  mimeType?: string;
}

export function progress(report: ReadonlyMap<string, unknown> | RTCStatsReport): Progress {
  const now: Progress = {
    at: performance.now(),
    captured: 0,
    encoded: 0,
    qp: 0,
    maxQp: 255,
    bitrate: 0,
  };
  const codecs = new Map<string, number>();
  let codec = "";
  report.forEach((s: Stat, id) => {
    if (s.type === "outbound-rtp") {
      now.encoded = s.framesEncoded ?? 0;
      now.qp = s.qpSum ?? 0;
      codec = s.codecId ?? "";
    }
    if (s.type === "media-source") now.captured = s.frames ?? 0;
    if (s.type === "codec") codecs.set(id, MAX_QP[s.mimeType ?? ""] ?? 255);
    if (s.type === "candidate-pair")
      now.bitrate = Math.max(now.bitrate, s.availableOutgoingBitrate ?? 0);
  });
  now.maxQp = codecs.get(codec) ?? 255;
  return now;
}
