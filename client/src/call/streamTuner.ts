import { qualities, type Quality } from "./streamQuality";
import { type Progress, progress, scaleFor, SizePicker } from "./streamSize";
import { badEncoder, cardProfiles, CardWatch, pickCodec, type Profile } from "./videoCodec";

export interface HardwareShare {
  quality: Quality;
  source?: MediaTrackSettings;
  profiles: ReadonlySet<Profile>;
  failed: () => void;
}

const CHECK_MS = 250;
const SLOW_ENCODE_S = 0.1;
const OVERLOAD_MS = 3_000;
const KEEP_BOTH = "maintain-framerate-and-resolution" as RTCDegradationPreference;

// WARN: Chrome guesses a low speed for new streams. Starting at full size drops most frames.
export class StreamTuner {
  private sender: RTCRtpSender | null = null;
  private track: MediaStreamTrack | null = null;
  private lastTrack: MediaStreamTrack | null = null;
  private timer = 0;
  private picker = new SizePicker();
  private format = "";
  private playable: readonly Profile[] = [];
  private card: ReadonlySet<Profile> = new Set();
  private checked = false;
  private cardFailed = false;
  private overloaded = false;
  private hardware?: HardwareShare;
  private applying: Promise<void> | null = null;
  private stale = false;

  allow(playable: readonly Profile[]) {
    if (playable.join() === this.playable.join()) return;
    this.playable = playable;
    if (this.checked || !playable.length) {
      void this.apply();
      return;
    }
    this.checked = true;
    void cardProfiles().then((card) => {
      this.card = card;
      void this.apply();
    });
  }

  begin(sender: RTCRtpSender, track: MediaStreamTrack, hardware?: HardwareShare) {
    const same = this.sender === sender && this.track === track;
    if (same && this.hardware === hardware) return this.applying;
    const previousSize = this.track === track ? this.picker.size : 0;
    if (this.lastTrack !== track) this.cardFailed = false;
    this.lastTrack = track;
    this.overloaded = false;
    this.stop();
    this.sender = sender;
    this.track = track;
    if (!same) this.format = "";
    this.hardware = hardware;
    this.picker = new SizePicker(hardware?.quality);
    this.picker.size = Math.min(previousSize, this.picker.full);
    this.follow(sender, track);
    return this.apply();
  }

  stop() {
    window.clearInterval(this.timer);
    this.sender = this.track = null;
    this.hardware = undefined;
  }

  private follow(sender: RTCRtpSender, track: MediaStreamTrack) {
    const watch = new CardWatch();
    let reading = false;
    let before: Progress | null = null;
    let slowSince: number | null = null;
    const timer = window.setInterval(async () => {
      if (reading) return;
      reading = true;
      const now = await sender.getStats().then(progress, () => null);
      reading = false;
      if (!now || this.timer !== timer || this.sender !== sender || this.track !== track) return;
      if (this.hardware && now.encoded > 0 && (!now.h264 || now.onCard === false)) {
        this.hardware.failed();
        return;
      }
      const broken = !this.cardFailed && watch.broken(now);
      if (broken) this.cardFailed = true;
      const bad = badEncoder(now);
      if (this.hardware && (broken || bad)) {
        this.hardware.failed();
        return;
      }
      if (bad) this.card = new Set();
      const frames = before ? now.encoded - before.encoded : 0;
      if (before && frames > 0) {
        const slow = (now.encodeTime - before.encodeTime) / frames >= SLOW_ENCODE_S;
        slowSince = slow ? (slowSince ?? now.at) : null;
      }
      before = now;
      const overloaded =
        !this.overloaded && slowSince !== null && now.at - slowSince >= OVERLOAD_MS;
      if (overloaded) this.overloaded = true;
      const source = now.source;
      const resized =
        this.hardware &&
        source &&
        (source.width !== this.hardware.source?.width ||
          source.height !== this.hardware.source.height);
      if (resized && this.hardware) this.hardware.source = source;
      const { size } = this.picker;
      if (this.picker.next(now) !== size || broken || bad || resized || overloaded)
        void this.apply();
    }, CHECK_MS);
    this.timer = timer;
  }

  private apply() {
    this.stale = true;
    if (!this.sender) return null;
    this.applying ??= this.applyAll().finally(() => {
      this.applying = null;
      if (this.stale) return this.apply() ?? undefined;
    });
    return this.applying;
  }

  // INVARIANT: one setParameters at a time, as Chrome rejects overlapping ones. A new card encoder starts small: its first frames are far too big and freeze a full-size stream.
  private async applyAll() {
    while (this.stale) {
      this.stale = false;
      const { sender, track } = this;
      if (!sender || !track) break;
      const hardware = this.hardware;
      const card = hardware?.profiles ?? this.card;
      const usable = new Set(this.cardFailed ? [] : this.playable.filter((p) => card.has(p)));
      const params = sender.getParameters();
      const codec = pickCodec(params.codecs, usable);
      if (hardware && codec?.mimeType.toLowerCase() !== "video/h264") {
        hardware.failed();
        break;
      }
      const target = qualities[hardware?.quality ?? "1080p60"];
      const format = `${codec?.mimeType} ${codec?.sdpFmtpLine}`;
      if (this.format && this.format !== format && usable.size)
        this.picker = new SizePicker(hardware?.quality);
      this.format = format;
      const encoding: RTCRtpEncodingParameters & { codec?: RTCRtpCodec } =
        params.encodings[0] ?? {};
      encoding.maxBitrate = target.bitrate;
      encoding.maxFramerate = target.framerate;
      encoding.scaleResolutionDownBy = scaleFor(
        hardware?.source ?? track.getSettings(),
        this.picker.size,
      );
      if (codec) encoding.codec = codec;
      params.encodings = [encoding, ...params.encodings.slice(1)];
      const keep = this.overloaded ? "maintain-resolution" : KEEP_BOTH;
      params.degradationPreference = hardware ? keep : "maintain-framerate";
      await sender.setParameters(params).catch((e: unknown) => {
        console.warn("setParameters", e);
        if (this.sender !== sender || this.track !== track) return;
        if (hardware) {
          hardware.failed();
          return;
        }
        if (!usable.size) return;
        this.cardFailed = this.stale = true;
      });
    }
  }
}
