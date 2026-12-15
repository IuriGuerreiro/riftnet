// INVARIANT: both sides rely on this order of media sections, as tracks carry no other name.
export const SLOTS = ["voice", "video", "stream"] as const;
export type Slot = (typeof SLOTS)[number];

const kindOf = { voice: "audio", video: "video", stream: "audio" } as const;
export const slotKind = (slot: Slot) => kindOf[slot];

const OPUS = {
  voice: ";usedtx=1;maxaveragebitrate=64000",
  video: "",
  stream: ";stereo=1",
} as const;

export function tuneAudio(sdp: string) {
  const [session, ...media] = sdp.split("\r\nm=");
  const tuned = media.map((section, index) => {
    const extra = OPUS[SLOTS[index] ?? "video"];
    return section.replace(/^a=fmtp:\d+ [^\r\n]*useinbandfec=[^\r\n]*/m, (line) => line + extra);
  });
  return [session, ...tuned].join("\r\nm=");
}

export function stunServer(sdp: string): string | undefined {
  const found = /^a=candidate:\S+ 1 udp \d+ (\S+) (\d+) typ host/im.exec(sdp);
  const [, host, port] = found ?? [];
  if (!host || !port) return undefined;
  return `stun:${host.includes(":") ? `[${host}]` : host}:${port}`;
}

const GATHER_MS = 2_000;

export function gathered(pc: RTCPeerConnection) {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise<void>((resolve) => {
    const timer = window.setTimeout(resolve, GATHER_MS);
    pc.addEventListener("icegatheringstatechange", () => {
      if (pc.iceGatheringState !== "complete") return;
      window.clearTimeout(timer);
      resolve();
    });
  });
}
