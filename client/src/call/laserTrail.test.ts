import { describe, expect, it } from "vitest";

import { type Dot, growTrails, type Trails } from "./laserWire";

const dot = (x: number, releasedAt: number | null = null): Dot => ({
  sender: 1n,
  host: 9n,
  x,
  y: 0.5,
  at: 0,
  releasedAt,
});

describe("growTrails", () => {
  it("records new positions and drops old ones", () => {
    const trails = new Map() as Trails;
    growTrails(trails, new Map([[1n, dot(0.1)]]), 9n, 0);
    growTrails(trails, new Map([[1n, dot(0.1)]]), 9n, 10);
    growTrails(trails, new Map([[1n, dot(0.2)]]), 9n, 20);
    expect(trails.get(1n)).toHaveLength(2);
    growTrails(trails, new Map([[1n, dot(0.2)]]), 9n, 500);
    expect(trails.has(1n)).toBe(false);
  });

  it("ignores other hosts and released beams", () => {
    const trails = new Map() as Trails;
    growTrails(trails, new Map([[1n, dot(0.1)]]), 7n, 0);
    growTrails(trails, new Map([[1n, dot(0.1, 0)]]), 9n, 0);
    expect(trails.size).toBe(0);
  });
});
