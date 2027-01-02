import { create } from "zustand";

import type { Call } from "../gen/v1/calls_pb";
import {
  allowed,
  applyBeam,
  type Beam,
  decodeLaser,
  type Dot,
  encodeLaser,
  prune,
} from "./laserWire";

interface LaserState {
  dots: ReadonlyMap<bigint, Dot>;
}

export const useLaser = create<LaserState>(() => ({ dots: new Map() }));

type Context = () => { call: Call | null; me: bigint | undefined };

let channel: RTCDataChannel | null = null;
let context: Context = () => ({ call: null, me: undefined });
let sweep = 0;

function ingest(b: Beam & { sender: bigint }) {
  const { call } = context();
  if (!allowed(call, b.sender, b.host)) return;
  useLaser.setState((s) => ({ dots: applyBeam(s.dots, b, performance.now()) }));
  sweep ||= window.setInterval(() => {
    const dots = prune(useLaser.getState().dots, performance.now());
    useLaser.setState({ dots });
    if (dots.size === 0) {
      window.clearInterval(sweep);
      sweep = 0;
    }
  }, 100);
}

export function attachLaser(ch: RTCDataChannel, ctx: Context) {
  channel = ch;
  context = ctx;
  ch.binaryType = "arraybuffer";
  ch.onmessage = (e: MessageEvent) => {
    if (!(e.data instanceof ArrayBuffer)) return;
    const beam = decodeLaser(e.data);
    if (beam) ingest(beam);
  };
}

export function detachLaser() {
  channel = null;
  context = () => ({ call: null, me: undefined });
  window.clearInterval(sweep);
  sweep = 0;
  useLaser.setState({ dots: new Map() });
}

export function sendBeam(b: Beam) {
  const { me } = context();
  if (me === undefined) return;
  if (channel?.readyState === "open") channel.send(encodeLaser(b));
  ingest({ ...b, sender: me });
}
