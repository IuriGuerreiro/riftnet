const START_PIXELS = 640 * 360;
const CHECK_MS = 250;
const FRAMES = 5;
const READY_BITRATE = 3_000_000;
const EASY = 0.4;
const MAX_QP: Record<string, number> = { "video/VP8": 127, "video/H264": 51 };

export interface Progress {
  captured: number;
  encoded: number;
  qp: number;
  maxQp: number;
  bitrate: number;
}

export function startScale({ width = 1920, height = 1080 }: MediaTrackSettings) {
  return Math.max(1, Math.sqrt((width * height) / START_PIXELS));
}

export function readyForFullSize(first: Progress, before: Progress, now: Progress) {
  const sent = now.encoded - first.encoded;
  const recent = now.encoded - before.encoded;
  if (sent <= 0) return false;
  if (recent === 0) return now.captured === before.captured;
  if (sent < FRAMES) return false;
  return now.bitrate >= READY_BITRATE || (now.qp - before.qp) / recent <= EASY * now.maxQp;
}

// WARN: Chrome guesses a low speed for new streams. Starting at full size drops most frames.
export class StreamStart {
  private sender: RTCRtpSender | null = null;
  private track: MediaStreamTrack | null = null;
  private timer = 0;

  begin(sender: RTCRtpSender, track: MediaStreamTrack) {
    if (this.sender === sender && this.track === track) return;
    this.stop();
    this.sender = sender;
    this.track = track;
    const scale = startScale(track.getSettings());
    void limit(sender, scale);
    if (scale > 1) this.grow(sender, track);
  }

  stop() {
    window.clearInterval(this.timer);
    this.sender = this.track = null;
  }

  private grow(sender: RTCRtpSender, track: MediaStreamTrack) {
    let first: Progress | null = null;
    let before: Progress | null = null;
    let reading = false;
    const timer = window.setInterval(async () => {
      if (reading) return;
      reading = true;
      const now = await sender.getStats().then(progress, () => null);
      reading = false;
      if (!now || this.timer !== timer || this.sender !== sender || this.track !== track) return;
      if (first && before && readyForFullSize(first, before, now)) {
        window.clearInterval(timer);
        void limit(sender, 1);
        return;
      }
      first ??= now;
      before = now;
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
  const now: Progress = { captured: 0, encoded: 0, qp: 0, maxQp: 255, bitrate: 0 };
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
