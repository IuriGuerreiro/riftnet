import type * as Werift from "werift";

import { RiftnetError } from "./error.js";

const CONNECT_TIMEOUT_MS = 15_000;
const AUDIO_CHANNEL = "call-audio-v1";
const OPUS_PAYLOAD_TYPE = 111;

export interface AudioPacket {
  userId: string;
  kind: "voice" | "screen";
  opus: Buffer;
  timestamp: number;
}

export interface VoiceHooks {
  join: (offer: string) => Promise<string>;
  onAudio: (packet: AudioPacket) => void;
  onLost: () => void;
}

export class Voice {
  private sequence = Math.floor(Math.random() * 0x8000);

  private constructor(
    private readonly werift: typeof Werift,
    private readonly pc: Werift.RTCPeerConnection,
    private readonly track: Werift.MediaStreamTrack,
  ) {}

  static async open({ join, onAudio, onLost }: VoiceHooks): Promise<Voice> {
    const werift = await import("werift");
    const opus = new werift.RTCRtpCodecParameters({
      mimeType: "audio/opus",
      clockRate: 48_000,
      channels: 2,
      payloadType: OPUS_PAYLOAD_TYPE,
      parameters: "minptime=10;useinbandfec=1",
    });
    const pc = new werift.RTCPeerConnection({
      iceServers: [],
      codecs: { audio: [opus], video: [] },
    });
    const track = new werift.MediaStreamTrack({ kind: "audio" });
    pc.addTransceiver(track, { direction: "sendrecv" });
    answerOffers(pc, onAudio);
    try {
      await pc.setLocalDescription(await pc.createOffer());
      const answer = await join(pc.localDescription?.sdp ?? "");
      await pc.setRemoteDescription({ type: "answer", sdp: answer });
      await connected(pc);
    } catch (error) {
      await pc.close();
      throw error;
    }
    pc.connectionStateChange.subscribe((state) => {
      if (state === "failed" || state === "closed") onLost();
    });
    return new Voice(werift, pc, track);
  }

  write(payload: Buffer, timestamp: number, marker: boolean) {
    this.sequence = (this.sequence + 1) & 0xffff;
    const header = new this.werift.RtpHeader({
      payloadType: OPUS_PAYLOAD_TYPE,
      sequenceNumber: this.sequence,
      timestamp: timestamp >>> 0,
      marker,
    });
    this.track.writeRtp(new this.werift.RtpPacket(header, payload));
  }

  close() {
    void this.pc.close().catch(() => {});
  }
}

function answerOffers(pc: Werift.RTCPeerConnection, onAudio: VoiceHooks["onAudio"]) {
  const channel = pc.createDataChannel(AUDIO_CHANNEL);
  const heard = new Set<string>();
  let last = Promise.resolve();
  channel.onMessage.subscribe((data) => {
    const offer = data.toString();
    last = last
      .then(async () => {
        await pc.setRemoteDescription({ type: "offer", sdp: offer });
        for (const { mid, kind, userId } of speakers(offer)) {
          const receiver = pc.getTransceivers().find((other) => other.mid === mid)?.receiver;
          if (!receiver || heard.has(mid)) continue;
          heard.add(mid);
          receiver.track.onReceiveRtp.subscribe(({ header, payload }) => {
            onAudio({ userId, kind, opus: payload, timestamp: header.timestamp });
          });
        }
        await pc.setLocalDescription(await pc.createAnswer());
        channel.send(withRejectedCodecs(pc.localDescription?.sdp ?? "", offer));
      })
      .catch(() => pc.close());
  });
}

export function speakers(offer: string) {
  return offer.split("\r\nm=").flatMap((section) => {
    const mid = midOf(section);
    const [, kind, userId] = /^a=msid:\S+ (voice|screen)-(\d+)-/m.exec(section) ?? [];
    if (!mid || !userId) return [];
    return [{ mid, userId, kind: kind === "screen" ? ("screen" as const) : ("voice" as const) }];
  });
}

function midOf(section: string) {
  return /^a=mid:(\S+)/m.exec(section)?.[1];
}

function connected(pc: Werift.RTCPeerConnection) {
  return new Promise<void>((resolve, reject) => {
    const fail = () => {
      clearTimeout(timer);
      reject(new RiftnetError("call_failed", "Couldn't connect to the call's audio"));
    };
    const timer = setTimeout(fail, CONNECT_TIMEOUT_MS);
    const check = (state: string) => {
      if (state === "failed" || state === "closed") fail();
      if (state !== "connected") return;
      clearTimeout(timer);
      resolve();
    };
    pc.connectionStateChange.subscribe(check);
    check(pc.connectionState);
  });
}

// WARN: werift drops the codecs of a rejected section, and the media server then ends the whole connection.
export function withRejectedCodecs(answer: string, offer: string): string {
  const offered = new Map(
    offer
      .split("\r\nm=")
      .slice(1)
      .map((section) => [midOf(section), section.split("\r\n")]),
  );
  const isCodec = (line: string) => /^a=(rtpmap|fmtp):/.test(line);
  return answer
    .split("\r\nm=")
    .map((section, index) => {
      const source = offered.get(midOf(section));
      if (index === 0 || !section.startsWith("audio 0 ") || !source) return section;
      const payloadTypes = source[0]?.split(" ").slice(3) ?? [];
      const [media = "", ...lines] = section.trimEnd().split("\r\n");
      const kept = [
        [...media.split(" ").slice(0, 3), ...payloadTypes].join(" "),
        ...lines.filter((line) => !isCodec(line)),
        ...source.filter(isCodec),
      ];
      return kept.join("\r\n") + (section.endsWith("\r\n") ? "\r\n" : "");
    })
    .join("\r\nm=");
}
