import { useEffect, useState } from "react";

import { mediaConnection } from "../stores/calls";

export function useCallStats(active: boolean) {
  const [info, setInfo] = useState("");
  const [rtt, setRtt] = useState<number | null>(null);
  useEffect(() => {
    if (!active) return;
    const last = new Map<string, { bytes: number; at: number }>();
    function mbps(r: {
      id: string;
      timestamp: number;
      bytesSent?: number;
      bytesReceived?: number;
    }) {
      const bytes = r.bytesSent ?? r.bytesReceived ?? 0;
      const prev = last.get(r.id);
      last.set(r.id, { bytes, at: r.timestamp });
      if (!prev || r.timestamp <= prev.at) return "";
      return `${(((bytes - prev.bytes) * 8) / (r.timestamp - prev.at) / 1000).toFixed(1)} Mbps`;
    }
    const t = setInterval(async () => {
      const stats = await mediaConnection()?.getStats();
      let rtt = 0;
      let got = 0;
      let lost = 0;
      let video = "";
      interface Stat {
        id: string;
        timestamp: number;
        type: string;
        kind?: string;
        nominated?: boolean;
        currentRoundTripTime?: number;
        packetsReceived?: number;
        packetsLost?: number;
        framesPerSecond?: number;
        frameWidth?: number;
        frameHeight?: number;
        bytesSent?: number;
        bytesReceived?: number;
        qualityLimitationReason?: string;
      }
      stats?.forEach((r: Stat) => {
        if (r.type === "candidate-pair" && r.nominated)
          rtt = Math.round((r.currentRoundTripTime ?? 0) * 1000);
        if (r.type === "inbound-rtp" && r.kind === "audio") {
          got += r.packetsReceived ?? 0;
          lost += r.packetsLost ?? 0;
        }
        if (r.type === "inbound-rtp" && r.kind === "video" && r.framesPerSecond) {
          video = `⬇ ${r.frameWidth}x${r.frameHeight}@${r.framesPerSecond} ${mbps(r)} · ${r.packetsLost ?? 0} lost`;
        }
        if (r.type === "outbound-rtp" && r.kind === "video" && r.framesPerSecond) {
          const why =
            r.qualityLimitationReason && r.qualityLimitationReason !== "none"
              ? ` (${r.qualityLimitationReason})`
              : "";
          video = `⬆ ${r.frameWidth}x${r.frameHeight}@${r.framesPerSecond} ${mbps(r)}${why}`;
        }
      });
      setRtt(rtt);
      setInfo(`${rtt} ms · ${got} in · ${lost} lost${video ? ` · ${video}` : ""}`);
    }, 1000);
    return () => {
      clearInterval(t);
      setInfo("");
      setRtt(null);
    };
  }, [active]);
  return { info, rtt };
}
