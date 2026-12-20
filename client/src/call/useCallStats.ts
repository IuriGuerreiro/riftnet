import { useEffect, useState } from "react";

import { mediaConnection } from "../stores/calls";
import { type CallStats, StatsReader } from "./callStats";

const POOR_RTT_MS = 200;

export const isWeak = (stats: CallStats | null) => (stats?.rtt ?? 0) > POOR_RTT_MS;
export function latency(stats: CallStats | null) {
  const rtt = stats?.rtt ?? null;
  return rtt === null ? "Connected" : `${rtt} ms`;
}

export function useCallStats(active: boolean) {
  const [stats, setStats] = useState<CallStats | null>(null);
  useEffect(() => {
    if (!active) return;
    let pc: RTCPeerConnection | null = null;
    let reader = new StatsReader();
    let stopped = false;
    const read = async () => {
      const next = mediaConnection();
      if (next !== pc) reader = new StatsReader();
      pc = next;
      const report = await next?.getStats();
      if (!stopped && next === pc) setStats(report ? reader.read(report) : null);
    };
    const timer = window.setInterval(() => void read(), 1000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      setStats(null);
    };
  }, [active]);
  return stats;
}
