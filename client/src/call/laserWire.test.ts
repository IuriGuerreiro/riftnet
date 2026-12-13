import { describe, expect, it } from "vitest";

import {
  allowed,
  applyBeam,
  decodeLaser,
  encodeLaser,
  LASER_BYTES,
  LASER_FADE_MS,
  LASER_STALE_MS,
  laserColor,
  opacity,
  placeDot,
  prune,
} from "./laserWire";
import { normalizePointer } from "./sharePlayWire";

function must<T>(v: T | null | undefined): T {
  if (v === null || v === undefined) throw new Error("missing");
  return v;
}

function viaSfu(sender: bigint, packet: Uint8Array): ArrayBuffer {
  const out = new Uint8Array(8 + packet.length);
  new DataView(out.buffer).setBigUint64(0, sender, false);
  out.set(packet, 8);
  return out.buffer;
}

describe("laser wire", () => {
  it("round-trips through the SFU's sender tag", () => {
    const packet = encodeLaser({ host: 9_007_199_254_740_993n, x: 0.25, y: 0.75, on: true });
    expect(packet.length).toBe(LASER_BYTES);
    const got = decodeLaser(viaSfu(42n, packet));
    expect(got?.sender).toBe(42n);
    expect(got?.host).toBe(9_007_199_254_740_993n);
    expect(got?.on).toBe(true);
    expect(got?.x).toBeCloseTo(0.25, 4);
    expect(got?.y).toBeCloseTo(0.75, 4);
  });

  it("clamps out-of-range points and carries release", () => {
    const got = decodeLaser(viaSfu(1n, encodeLaser({ host: 2n, x: -1, y: 3, on: false })));
    expect(got).toMatchObject({ x: 0, y: 1, on: false });
  });

  it("rejects packets of the wrong size", () => {
    expect(decodeLaser(new ArrayBuffer(8 + LASER_BYTES - 1))).toBeNull();
    expect(decodeLaser(new ArrayBuffer(8 + LASER_BYTES + 1))).toBeNull();
  });
});

describe("laser dots", () => {
  const on = { sender: 7n, host: 1n, x: 0.5, y: 0.5, on: true };

  it("shows while held and fades after release", () => {
    let dots = applyBeam(new Map(), on, 0);
    expect(opacity(must(dots.get(7n)), 100)).toBe(1);
    dots = applyBeam(dots, { ...on, on: false }, 100);
    expect(opacity(must(dots.get(7n)), 100 + LASER_FADE_MS / 2)).toBeCloseTo(0.5);
    expect(prune(dots, 100 + LASER_FADE_MS).size).toBe(0);
  });

  it("times out when the release packet is lost", () => {
    const dots = applyBeam(new Map(), on, 0);
    expect(opacity(must(dots.get(7n)), LASER_STALE_MS)).toBe(1);
    expect(prune(dots, LASER_STALE_MS + LASER_FADE_MS + 1).size).toBe(0);
  });

  it("ignores a release for a pointer it never saw", () => {
    expect(applyBeam(new Map(), { ...on, on: false }, 0).size).toBe(0);
  });

  it("keeps one dot per sender", () => {
    let dots = applyBeam(new Map(), on, 0);
    dots = applyBeam(dots, { ...on, x: 0.9 }, 10);
    dots = applyBeam(dots, { ...on, sender: 8n }, 10);
    expect(dots.size).toBe(2);
    expect(dots.get(7n)?.x).toBe(0.9);
  });
});

describe("allowed (host control)", () => {
  const call = { sharingUserIds: [1n], laserUserIds: [1n], participantIds: [1n, 2n] };

  it("needs a sharing host that allows the laser and a sender in the call", () => {
    expect(allowed(call, 2n, 1n)).toBe(true);
    expect(allowed(call, 1n, 1n)).toBe(true);
    expect(allowed({ ...call, laserUserIds: [] }, 2n, 1n)).toBe(false);
    expect(allowed({ ...call, sharingUserIds: [] }, 2n, 1n)).toBe(false);
    expect(allowed(call, 3n, 1n)).toBe(false);
    expect(allowed(call, 2n, 2n)).toBe(false);
    expect(allowed(null, 2n, 1n)).toBe(false);
  });
});

describe("placeDot alignment", () => {
  const layer = { left: 0, top: 0, width: 0, height: 0 };

  it("lands on the same frame pixel for a wide tile and a tall fullscreen", () => {
    const wide = { left: 0, top: 0, width: 1600, height: 450 };
    const tall = { left: 0, top: 0, width: 800, height: 1200 };
    const at = normalizePointer(800, 225, wide, 1920, 1080);
    expect(at).toEqual({ x: 0.5, y: 0.5 });
    expect(placeDot(0.5, 0.5, tall, layer, 1920, 1080)).toEqual({ left: 400, top: 600 });
    expect(placeDot(0, 0, wide, layer, 1920, 1080)).toEqual({ left: 400, top: 0 });
    expect(placeDot(0, 0, tall, layer, 1920, 1080)).toEqual({ left: 0, top: 375 });
  });

  it("is the inverse of normalizePointer, including letterbox and offsets", () => {
    const video = { left: 37, top: 91, width: 640, height: 640 };
    const box = { left: 30, top: 80, width: 700, height: 700 };
    for (const [w, h] of [
      [1920, 1080],
      [1080, 1920],
      [2560, 1080],
    ] as const) {
      const p = must(placeDot(0.3, 0.8, video, box, w, h));
      const back = must(normalizePointer(p.left + box.left, p.top + box.top, video, w, h));
      expect(back.x).toBeCloseTo(0.3);
      expect(back.y).toBeCloseTo(0.8);
    }
  });

  it("follows a zoomed (scaled and panned) video box", () => {
    const zoomed = { left: -400, top: -225, width: 1600, height: 900 };
    expect(placeDot(0.5, 0.5, zoomed, layer, 1920, 1080)).toEqual({ left: 400, top: 225 });
  });

  it("returns null before the video has a size", () => {
    expect(placeDot(0.5, 0.5, { left: 0, top: 0, width: 10, height: 10 }, layer, 0, 0)).toBeNull();
  });
});

describe("laserColor", () => {
  it("is stable per user", () => {
    expect(laserColor(123n)).toBe(laserColor(123n));
    expect(laserColor(1n)).toMatch(/^#[0-9a-f]{6}$/);
  });
});
