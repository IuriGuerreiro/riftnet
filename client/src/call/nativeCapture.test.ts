import { afterEach, beforeEach, expect, it, vi } from "vitest";

const app = vi.hoisted(() => ({
  frame: vi.fn<(texture: unknown) => void>(),
  invoke: vi.fn<(cmd: string, args?: unknown) => Promise<unknown>>((cmd) =>
    Promise.resolve(cmd === "display_media_capture" ? { width: 3840, height: 2160 } : null),
  ),
}));
vi.mock("../platform/desktop", () => ({
  onTexture: (cb: (texture: unknown) => void) => app.frame.mockImplementation(cb),
  invoke: app.invoke,
  listen: () => Promise.resolve(() => {}),
}));

import {
  setCaptureQuality,
  setCaptureWatched,
  slowCopy,
  startNativeCapture,
  stopNativeCapture,
  usesNativeCapture,
} from "./nativeCapture";

let open = 0;
const makeFrame = (timestamp: number): object => {
  open++;
  return { timestamp, close: () => open--, clone: () => makeFrame(timestamp) };
};

class FakeGenerator {
  readyState = "live";
  got: number[] = [];
  writable = {
    getWriter: () => ({
      desiredSize: 1,
      write: (frame: { timestamp: number; close: () => void }) => {
        this.got.push(frame.timestamp);
        frame.close();
        return Promise.resolve();
      },
      close: () => {
        this.readyState = "ended";
        return Promise.resolve();
      },
    }),
  };
  stop() {
    this.readyState = "ended";
  }
}
const got = (track: MediaStreamTrack) => (track as unknown as FakeGenerator).got;

function show(frames: number, fps: number, from = 0) {
  for (let i = 0; i < frames; i++)
    app.frame({ getVideoFrame: () => makeFrame(from + (i * 1e6) / fps) });
}

beforeEach(() => {
  open = 0;
  app.invoke.mockClear();
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("MediaStreamTrackGenerator", FakeGenerator);
});
afterEach(() => {
  setCaptureWatched(true);
  stopNativeCapture();
  vi.unstubAllGlobals();
});

async function capture() {
  const starting = startNativeCapture("1080p120", () => {});
  await vi.waitFor(() =>
    expect(app.invoke).toHaveBeenCalledWith("display_media_capture", {
      fps: 120,
      maxPixels: 1920 * 1080,
    }),
  );
  show(1, 120);
  const native = await starting;
  if (!native) throw new Error("no capture");
  return native;
}

it("asks for the stream's size but reports the screen's", async () => {
  expect((await capture()).screen).toEqual({ width: 3840, height: 2160 });
});

it("feeds copies at their own rate and leaves no frame open", async () => {
  const { track } = await capture();
  const preview = slowCopy(track, 15);
  const clip = slowCopy(track, 30);
  show(120, 120, 1e6);
  expect(got(track)).toHaveLength(121);
  expect(got(preview)).toHaveLength(15);
  expect(got(clip)).toHaveLength(30);

  preview.stop();
  show(120, 120, 2e6);
  expect(got(preview)).toHaveLength(15);
  expect(got(clip)).toHaveLength(60);
  expect(open).toBe(0);

  stopNativeCapture();
  expect(clip.readyState).toBe("ended");
});

it("captures slower while nobody watches", async () => {
  await capture();
  setCaptureWatched(true);
  setCaptureWatched(false);
  setCaptureWatched(false);
  setCaptureWatched(true);
  const rates = app.invoke.mock.calls.filter(([cmd]) => cmd === "display_media_capture_rate");
  expect(rates.map(([, args]) => args)).toEqual([{ fps: 30 }, { fps: 120 }]);
});

it("applies unwatched rate once capture finishes starting", async () => {
  let resolveCapture: (v: unknown) => void = () => {};
  app.invoke.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveCapture = resolve;
      }),
  );
  const starting = startNativeCapture("1080p120", () => {});
  await vi.waitFor(() =>
    expect(app.invoke).toHaveBeenCalledWith("display_media_capture", expect.anything()),
  );
  setCaptureWatched(false);
  expect(app.invoke).not.toHaveBeenCalledWith("display_media_capture_rate", expect.anything());
  resolveCapture({ width: 3840, height: 2160 });
  await vi.waitFor(() =>
    expect(app.invoke).toHaveBeenCalledWith("display_media_capture_rate", { fps: 30 }),
  );
  show(1, 120);
  await starting;
});

it("changes the running capture without replacing its track", async () => {
  const { track } = await capture();
  app.invoke.mockClear();
  await setCaptureQuality(track, "1440p60");
  expect(app.invoke).toHaveBeenLastCalledWith("display_media_capture_rate", {
    fps: 60,
    maxPixels: 2560 * 1440,
  });
  setCaptureWatched(false);
  setCaptureWatched(true);
  expect(app.invoke).toHaveBeenLastCalledWith("display_media_capture_rate", { fps: 60 });
  expect(track.readyState).toBe("live");
  expect(usesNativeCapture(track)).toBe(true);

  stopNativeCapture();
  expect(usesNativeCapture(track)).toBe(false);
});
