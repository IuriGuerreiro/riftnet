import { progress, scaleFor, SizePicker } from "./streamSize";
import { badEncoder, cardProfiles, CardWatch, pickCodec, type Profile } from "./videoCodec";

const CHECK_MS = 250;

// WARN: Chrome guesses a low speed for new streams. Starting at full size drops most frames.
export class StreamTuner {
  private sender: RTCRtpSender | null = null;
  private track: MediaStreamTrack | null = null;
  private timer = 0;
  private picker = new SizePicker();
  private format = "";
  private playable: readonly Profile[] = [];
  private card: ReadonlySet<Profile> = new Set();
  private checked = false;
  private cardFailed = false;
  private applying = false;
  private stale = false;

  allow(playable: readonly Profile[]) {
    if (playable.join() === this.playable.join()) return;
    this.playable = playable;
    if (this.checked || !playable.length) {
      this.apply();
      return;
    }
    this.checked = true;
    void cardProfiles().then((card) => {
      this.card = card;
      this.apply();
    });
  }

  begin(sender: RTCRtpSender, track: MediaStreamTrack) {
    if (this.sender === sender && this.track === track) return;
    if (this.track !== track) this.cardFailed = false;
    this.stop();
    this.sender = sender;
    this.track = track;
    this.format = "";
    this.picker = new SizePicker();
    this.apply();
    this.follow(sender, track);
  }

  stop() {
    window.clearInterval(this.timer);
    this.sender = this.track = null;
  }

  private follow(sender: RTCRtpSender, track: MediaStreamTrack) {
    const watch = new CardWatch();
    let reading = false;
    const timer = window.setInterval(async () => {
      if (reading) return;
      reading = true;
      const now = await sender.getStats().then(progress, () => null);
      reading = false;
      if (!now || this.timer !== timer || this.sender !== sender || this.track !== track) return;
      const broken = !this.cardFailed && watch.broken(now);
      if (broken) this.cardFailed = true;
      const bad = this.card.size > 0 && badEncoder(now);
      if (bad) this.card = new Set();
      const { size } = this.picker;
      if (this.picker.next(now) !== size || broken || bad) this.apply();
    }, CHECK_MS);
    this.timer = timer;
  }

  private apply() {
    this.stale = true;
    if (!this.applying) void this.applyAll();
  }

  // INVARIANT: one setParameters at a time, as Chrome rejects overlapping ones. A new card encoder starts small: its first frames are far too big and freeze a full-size stream.
  private async applyAll() {
    this.applying = true;
    while (this.stale) {
      this.stale = false;
      const { sender, track } = this;
      if (!sender || !track) break;
      const usable = new Set(this.cardFailed ? [] : this.playable.filter((p) => this.card.has(p)));
      const params = sender.getParameters();
      const codec = pickCodec(params.codecs, usable);
      const format = `${codec?.mimeType} ${codec?.sdpFmtpLine}`;
      if (this.format && this.format !== format && usable.size) this.picker = new SizePicker();
      this.format = format;
      const encoding: RTCRtpEncodingParameters & { codec?: RTCRtpCodec } =
        params.encodings[0] ?? {};
      encoding.maxBitrate = 8_000_000;
      encoding.maxFramerate = 60;
      encoding.scaleResolutionDownBy = scaleFor(track.getSettings(), this.picker.size);
      if (codec) encoding.codec = codec;
      params.encodings = [encoding, ...params.encodings.slice(1)];
      params.degradationPreference = "maintain-framerate";
      await sender.setParameters(params).catch((e: unknown) => {
        console.warn("setParameters", e);
        if (!usable.size) return;
        this.cardFailed = this.stale = true;
      });
    }
    this.applying = false;
  }
}
