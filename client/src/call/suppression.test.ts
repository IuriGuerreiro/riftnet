import { describe, expect, it } from "vitest";

import { upgradeSuppression } from "./audioPreferences";
import { LoadWatch, Reframer } from "./deepFilterFraming";
import {
  attenuationLimit,
  gated,
  needsWorklet,
  suppressionNotice,
  suppressorChain,
} from "./suppression";

describe("suppressorChain", () => {
  it("falls back from DeepFilterNet to RNNoise to a noise gate", () => {
    expect(suppressorChain("deep")).toEqual(["deep", "rnnoise", "gate"]);
    expect(suppressorChain("enhanced")).toEqual(["rnnoise", "gate"]);
    expect(suppressorChain("standard")).toEqual(["browser"]);
    expect(suppressorChain("off")).toEqual(["none"]);
  });

  it("needs a 48 kHz worklet only for the model suppressors", () => {
    expect(needsWorklet("deep")).toBe(true);
    expect(needsWorklet("enhanced")).toBe(true);
    expect(needsWorklet("standard")).toBe(false);
    expect(needsWorklet("off")).toBe(false);
  });
});

describe("gated", () => {
  it("gates an open mic only when the noise gate is the fallback", () => {
    expect(gated("open", "gate")).toBe(true);
    expect(gated("open", "deep")).toBe(false);
    expect(gated("voice", "deep")).toBe(true);
    expect(gated("push", "gate")).toBe(false);
  });
});

describe("suppressionNotice", () => {
  it("says nothing when the chosen suppressor runs", () => {
    expect(suppressionNotice("deep", "deep")).toBe("");
    expect(suppressionNotice("enhanced", "rnnoise")).toBe("");
  });

  it("explains each fallback", () => {
    expect(suppressionNotice("deep", "rnnoise")).toMatch(/Using RNNoise/);
    expect(suppressionNotice("deep", "gate")).toMatch(/noise gate/);
    expect(suppressionNotice("enhanced", "browser")).toMatch(/unavailable/);
  });
});

describe("attenuationLimit", () => {
  it("removes all noise at full strength and less as strength drops", () => {
    expect(attenuationLimit(100)).toBe(100);
    expect(attenuationLimit(0)).toBe(6);
    expect(attenuationLimit(50)).toBeGreaterThan(attenuationLimit(25));
    expect(attenuationLimit(99)).toBeLessThan(attenuationLimit(100));
  });
});

describe("Reframer", () => {
  it("turns 128-sample quanta into 480-sample frames with one hop of delay", () => {
    const reframer = new Reframer(480);
    const total = 128 * 300;
    const out: number[] = [];
    let frames = 0;
    for (let start = 0; start < total; start += 128) {
      const source = Float32Array.from({ length: 128 }, (_, i) => start + i + 1);
      const target = new Float32Array(128);
      const result = reframer.process(source, target, (frame) => {
        expect(frame.length).toBe(480);
      });
      expect(result.underrun).toBe(false);
      frames += result.frames;
      out.push(...target);
    }
    expect(frames).toBe(Math.floor(total / 480));
    expect(out.slice(0, 480).every((value) => value === 0)).toBe(true);
    expect(out.slice(480, 485)).toEqual([1, 2, 3, 4, 5]);
    expect(out.at(-1)).toBe(total - 480);
  });

  it("passes the cleaned frame through", () => {
    const reframer = new Reframer(480);
    const target = new Float32Array(128);
    for (let i = 0; i < 8; i++)
      reframer.process(new Float32Array(128).fill(1), target, (frame) => frame.fill(0.5));
    expect([...target]).toEqual(Array.from({ length: 128 }, () => 0.5));
  });
});

describe("LoadWatch", () => {
  it("reports once after two slow windows in a row", () => {
    const watch = new LoadWatch(1000, 0.7, 2);
    expect(watch.add(800, 1000)).toBe(false);
    expect(watch.add(800, 1000)).toBe(true);
    expect(watch.add(800, 1000)).toBe(false);
  });

  it("forgives a single slow window", () => {
    const watch = new LoadWatch(1000, 0.7, 2);
    expect(watch.add(900, 1000)).toBe(false);
    expect(watch.add(100, 1000)).toBe(false);
    expect(watch.add(900, 1000)).toBe(false);
  });
});

describe("upgradeSuppression", () => {
  it("moves old saved suppression to DeepFilterNet but keeps Off", () => {
    expect(upgradeSuppression({ suppression: "standard" }, 0)).toEqual({ suppression: "deep" });
    expect(upgradeSuppression({ suppression: "enhanced" }, 0)).toEqual({ suppression: "deep" });
    expect(upgradeSuppression({ suppression: "off" }, 0)).toEqual({ suppression: "off" });
  });

  it("leaves current settings alone", () => {
    expect(upgradeSuppression({ suppression: "standard" }, 1)).toEqual({ suppression: "standard" });
  });
});
