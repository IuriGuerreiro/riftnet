import { describe, expect, it } from "vitest";

import { type PickRequest, withThumbnails } from "./pickerState";

const request: PickRequest = {
  requestId: "1",
  audio: false,
  sources: [
    { id: "screen:0:0", name: "Screen 1", kind: "screen", thumbnail: null, icon: null },
    { id: "window:9:0", name: "Notepad", kind: "window", thumbnail: null, icon: null },
  ],
};

describe("withThumbnails", () => {
  it("fills in thumbnails and icons for matching sources", () => {
    const next = withThumbnails(request, {
      requestId: "1",
      sources: [{ id: "window:9:0", thumbnail: "data:t", icon: "data:i" }],
    });
    expect(next.sources[1]).toMatchObject({ thumbnail: "data:t", icon: "data:i" });
    expect(next.sources[0]).toBe(request.sources[0]);
  });

  it("ignores updates for another request", () => {
    const next = withThumbnails(request, {
      requestId: "2",
      sources: [{ id: "screen:0:0", thumbnail: "data:t", icon: null }],
    });
    expect(next).toBe(request);
  });
});
