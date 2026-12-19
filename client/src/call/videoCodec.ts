import { qualities, type Quality } from "./streamQuality";
import type { Progress } from "./streamSize";

const BROKEN_MS = 1_000;
const STUCK_MS = 3_000;
const STUCK_BITRATE = 1_000_000;

// INVARIANT: baseline profiles stay out. Chrome encodes them on the processor, worse than VP8.
const PROFILES = { high: "6400", main: "4d00" } as const;
export type Profile = keyof typeof PROFILES;
const BEST_FIRST: Profile[] = ["high", "main"];

const fits = (codec: RTCRtpCodec, profile: Profile) =>
  codec.mimeType.toLowerCase() === "video/h264" &&
  (codec.sdpFmtpLine ?? "").includes("packetization-mode=1") &&
  (codec.sdpFmtpLine ?? "").includes(`profile-level-id=${PROFILES[profile]}`);

export function pickCodec<T extends RTCRtpCodec>(codecs: T[], usable: ReadonlySet<Profile>) {
  for (const profile of BEST_FIRST) {
    const codec = usable.has(profile) && codecs.find((c) => fits(c, profile));
    if (codec) return codec;
  }
  return codecs.find((c) => c.mimeType.toLowerCase() === "video/vp8");
}

export async function cardProfiles(
  quality: Quality = "1080p60",
  direction: "encode" | "decode" = "encode",
): Promise<ReadonlySet<Profile>> {
  const { level, ...target } = qualities[quality];
  const found = new Set<Profile>();
  await Promise.all(
    BEST_FIRST.map(async (profile) => {
      const contentType = `video/H264;level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=${PROFILES[profile]}${level}`;
      const video = { contentType, ...target };
      try {
        const info =
          direction === "encode"
            ? await navigator.mediaCapabilities.encodingInfo({ type: "webrtc", video })
            : await navigator.mediaCapabilities.decodingInfo({ type: "webrtc", video });
        if (info.supported && info.powerEfficient) found.add(profile);
      } catch (e) {
        console.warn("Video capability check failed", e);
      }
    }),
  );
  return found;
}

export async function configureDecoder(video: RTCRtpTransceiver) {
  let profiles = await cardProfiles("1440p120", "decode");
  if (!profiles.size) profiles = await cardProfiles("1080p60", "decode");
  const codecs = RTCRtpReceiver.getCapabilities("video")?.codecs ?? [];
  const allowed = BEST_FIRST.flatMap((p) =>
    profiles.has(p) ? codecs.filter((c) => fits(c, p)) : [],
  );
  if (video.receiver.track.readyState === "ended") return false;
  if (allowed.length) {
    try {
      video.setCodecPreferences([
        ...allowed,
        ...codecs.filter((c) => c.mimeType.toLowerCase() === "video/rtx"),
      ]);
      return true;
    } catch (e) {
      console.warn("GPU decoder negotiation failed", e);
    }
  }
  video.direction = "sendonly";
  return false;
}

type DecoderStats = RTCInboundRtpStreamStats & { powerEfficientDecoder?: boolean };

export function watchDecoder(video: RTCRtpTransceiver, failed: () => void) {
  const { receiver } = video;
  const active = () => receiver.track.readyState === "live" && !receiver.track.muted;
  let reading = false;
  const timer = window.setInterval(async () => {
    if (receiver.track.readyState === "ended") {
      window.clearInterval(timer);
      return;
    }
    if (reading || !active()) return;
    reading = true;
    const report = await receiver.getStats().catch(() => null);
    reading = false;
    if (!report || !active()) return;
    const inbound: DecoderStats[] = [];
    report.forEach((s: DecoderStats) => inbound.push(s));
    if (
      inbound.some(
        (s) =>
          s.type === "inbound-rtp" &&
          (s.framesDecoded ?? 0) > 0 &&
          s.powerEfficientDecoder === false,
      )
    ) {
      window.clearInterval(timer);
      video.stop();
      failed();
    }
  }, 500);
}

// WARN: Chrome on Windows picks this encoder by default. It turns moving 3D pictures blocky and delays them, worse than VP8. Its name is only known once a stream runs.
export const badEncoder = (now: Progress) =>
  now.h264 && now.encoder.startsWith("D3D12VideoEncodeAccelerator");

export class CardWatch {
  private offCardSince: number | null = null;
  private last: Progress | null = null;

  broken(now: Progress) {
    if (!now.h264) {
      this.offCardSince = this.last = null;
      return false;
    }
    if (now.onCard === false) this.offCardSince ??= now.at;
    else this.offCardSince = null;
    if (!this.last || now.encoded > this.last.encoded || now.captured === this.last.captured)
      this.last = now;
    const offCard = this.offCardSince !== null && now.at - this.offCardSince >= BROKEN_MS;
    return offCard || (now.at - this.last.at >= STUCK_MS && now.bitrate >= STUCK_BITRATE);
  }
}
