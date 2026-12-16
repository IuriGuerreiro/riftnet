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

export async function cardProfiles(): Promise<ReadonlySet<Profile>> {
  const found = new Set<Profile>();
  for (const profile of BEST_FIRST) {
    const contentType = `video/H264;level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=${PROFILES[profile]}1f`;
    const video = { contentType, width: 1920, height: 1080, bitrate: 8_000_000, framerate: 60 };
    try {
      const info = await navigator.mediaCapabilities.encodingInfo({ type: "webrtc", video });
      if (info.supported && info.powerEfficient) found.add(profile);
    } catch (e) {
      console.warn("encodingInfo", e);
    }
  }
  return found;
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
