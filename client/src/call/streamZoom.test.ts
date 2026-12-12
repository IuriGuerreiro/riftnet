import { describe, expect, it } from "vitest";

import {
  clampView,
  gripFor,
  IDENTITY,
  isZoomed,
  MAX_SCALE,
  onGestureSurface,
  panBy,
  type StreamView,
  toContent,
  viewTransform,
  wheelFactor,
  zoomAt,
} from "./streamZoom";

const close = (v: StreamView, want: StreamView) => {
  expect(v.s).toBeCloseTo(want.s);
  expect(v.tx).toBeCloseTo(want.tx);
  expect(v.ty).toBeCloseTo(want.ty);
};

describe("zoomAt", () => {
  it("keeps the content under the anchor fixed", () => {
    const v = zoomAt(IDENTITY, 2, 0.25, 0.75);
    close(v, { s: 2, tx: -0.25, ty: -0.75 });
    const p = toContent(v, 0.25, 0.75);
    expect(p.x).toBeCloseTo(0.25);
    expect(p.y).toBeCloseTo(0.75);
  });

  it("zooms around the center by default", () => {
    close(zoomAt(IDENTITY, 2), { s: 2, tx: -0.5, ty: -0.5 });
  });

  it("clamps scale between 1x and the max", () => {
    expect(zoomAt(IDENTITY, 0.5)).toEqual(IDENTITY);
    expect(zoomAt(IDENTITY, 100).s).toBe(MAX_SCALE);
  });

  it("returns to identity when zoomed back out", () => {
    expect(zoomAt(zoomAt(IDENTITY, 3, 0.1, 0.9), 1 / 3, 0.7, 0.2)).toEqual(IDENTITY);
  });

  it("ignores bad factors", () => {
    const v = zoomAt(IDENTITY, 2);
    expect(zoomAt(v, 0)).toBe(v);
    expect(zoomAt(v, Number.NaN)).toBe(v);
    expect(zoomAt(v, -1)).toBe(v);
  });

  it("anchoring at an edge never exposes empty space", () => {
    const v = zoomAt(zoomAt(IDENTITY, 2, 0, 0), 0.75, 1, 1);
    expect(v.tx).toBeLessThanOrEqual(0);
    expect(v.tx).toBeGreaterThanOrEqual(1 - v.s);
  });
});

describe("panBy", () => {
  it("does nothing at 1x", () => {
    expect(panBy(IDENTITY, 0.3, -0.2)).toEqual(IDENTITY);
  });

  it("moves within the zoomed bounds", () => {
    close(panBy({ s: 2, tx: -0.5, ty: -0.5 }, 0.2, -0.1), { s: 2, tx: -0.3, ty: -0.6 });
  });

  it("stops at the edges", () => {
    close(panBy({ s: 2, tx: -0.5, ty: -0.5 }, 5, -5), { s: 2, tx: 0, ty: -1 });
  });
});

describe("clampView", () => {
  it("snaps tiny or negative scale to identity", () => {
    expect(clampView({ s: 0.2, tx: 4, ty: -4 })).toEqual(IDENTITY);
  });
});

describe("wheelFactor", () => {
  it("zooms in on scroll up and out on scroll down", () => {
    expect(wheelFactor(-100, 0, false)).toBeGreaterThan(1);
    expect(wheelFactor(100, 0, false)).toBeLessThan(1);
    expect(wheelFactor(0, 0, false)).toBe(1);
  });

  it("is symmetric so scrolling back restores the scale", () => {
    expect(wheelFactor(-120, 0, false) * wheelFactor(120, 0, false)).toBeCloseTo(1);
  });

  it("treats line and page deltas like pixels", () => {
    expect(wheelFactor(3, 1, false)).toBeCloseTo(wheelFactor(48, 0, false));
    expect(wheelFactor(0.1, 2, false)).toBeCloseTo(wheelFactor(40, 0, false));
  });

  it("caps huge deltas", () => {
    expect(wheelFactor(-1e6, 0, false)).toBeCloseTo(wheelFactor(-200, 0, false));
  });

  it("is more sensitive for trackpad pinch", () => {
    expect(wheelFactor(-10, 0, true)).toBeGreaterThan(wheelFactor(-10, 0, false));
  });
});

describe("viewTransform", () => {
  it("is empty at 1x so the video is untouched", () => {
    expect(viewTransform(IDENTITY)).toBeUndefined();
    expect(isZoomed(IDENTITY)).toBe(false);
  });

  it("translates in percent of the video box, then scales", () => {
    expect(viewTransform({ s: 2, tx: -0.5, ty: -0.25 })).toBe("translate(-50%, -25%) scale(2)");
  });
});

describe("onGestureSurface", () => {
  const box = { tagName: "DIV" } as unknown as EventTarget;
  it("starts gestures on the video", () => {
    expect(onGestureSurface({ tagName: "VIDEO" } as unknown as EventTarget, box)).toBe(true);
  });

  it("accepts the box itself, where pointer capture retargets dblclick", () => {
    expect(onGestureSurface(box, box)).toBe(true);
  });

  it("ignores overlay buttons and missing targets", () => {
    expect(onGestureSurface({ tagName: "BUTTON" } as unknown as EventTarget, box)).toBe(false);
    expect(onGestureSurface(null, box)).toBe(false);
  });
});

describe("gripFor (zoom and laser share the stream)", () => {
  it("pans with left-drag and one finger when pointers are off", () => {
    expect(gripFor("mouse", 0, false)).toBe("solo");
    expect(gripFor("touch", 0, false)).toBe("solo");
    expect(gripFor("pen", 0, false)).toBe("solo");
  });

  it("leaves left-drag to the laser when pointers are on", () => {
    expect(gripFor("mouse", 0, true)).toBe("none");
  });

  it("keeps middle-drag as a pan in both modes", () => {
    expect(gripFor("mouse", 1, false)).toBe("solo");
    expect(gripFor("mouse", 1, true)).toBe("solo");
  });

  it("only counts fingers toward a pinch when pointers are on", () => {
    expect(gripFor("touch", 0, true)).toBe("pinch");
    expect(gripFor("pen", 0, true)).toBe("pinch");
  });

  it("ignores right-click and other buttons", () => {
    expect(gripFor("mouse", 2, false)).toBe("none");
    expect(gripFor("mouse", 2, true)).toBe("none");
    expect(gripFor("mouse", 3, false)).toBe("none");
  });
});
