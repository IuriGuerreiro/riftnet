import { app, desktopCapturer } from "electron";

import { loadNative } from "./native.mjs";
import { setCaptureRate, startCapture, stopCapture } from "./nativeCapture.mjs";

export const PICK_EVENT = "display-media://pick";
export const THUMBS_EVENT = "display-media://thumbnails";
export const CANCEL_EVENT = "display-media://cancel";
const PICK_TIMEOUT_MS = 120_000;

// WARN: on Wayland the portal picker waits on the user (no timeout); >1 source back means no portal ran.
function portalPicks() {
  return (
    process.platform === "linux" &&
    (process.env.XDG_SESSION_TYPE === "wayland" ||
      (!process.env.XDG_SESSION_TYPE && Boolean(process.env.WAYLAND_DISPLAY)))
  );
}

const SOURCES_TIMEOUT_MS = 5_000;
const NO_PICKER_MS = 500;

function withTimeout(promise) {
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => {
      resolve(null);
    }, SOURCES_TIMEOUT_MS);
  });
  return Promise.race([promise, timeout]).finally(() => {
    clearTimeout(timer);
  });
}

// WARN: capture can hang on some X servers; retry with different options, or Electron joins the stuck call.
async function getSources(options) {
  const sources = await withTimeout(desktopCapturer.getSources(options));
  if (sources) return sources;
  const { width } = options.thumbnailSize;
  const retrySize = width > 16 ? { width: 0, height: 0 } : { width: 16, height: 9 };
  const plain = await withTimeout(
    desktopCapturer.getSources({ ...options, fetchWindowIcons: false, thumbnailSize: retrySize }),
  );
  if (plain) return plain;
  throw new Error("desktopCapturer.getSources timed out");
}

function imageUrl(image) {
  return image && !image.isEmpty() ? image.toDataURL() : null;
}

export function screenPicker() {
  const pending = new Map();
  let nextId = 0;
  let generation = 0;
  let chosen = null;
  let failure = null;

  async function sendThumbnails(frame, requestId) {
    const kinds = [
      { types: ["screen"], thumbnailSize: { width: 320, height: 180 } },
      { types: ["window"], thumbnailSize: { width: 320, height: 180 }, fetchWindowIcons: true },
    ];
    await Promise.all(
      kinds.map(async (options) => {
        const sources =
          (await withTimeout(desktopCapturer.getSources(options)).catch(() => null)) ?? [];
        if (!pending.has(requestId) || frame.isDestroyed?.()) return;
        frame.send(THUMBS_EVENT, {
          requestId,
          sources: sources.map((s) => ({
            id: s.id,
            thumbnail: imageUrl(s.thumbnail),
            icon: imageUrl(s.appIcon),
          })),
        });
      }),
    );
  }

  function finish(requestId, choice) {
    const p = pending.get(requestId);
    if (!p) return false;
    pending.delete(requestId);
    clearTimeout(p.timer);
    if (choice === null && !p.frame.isDestroyed?.()) p.frame.send(CANCEL_EVENT, { requestId });
    p.resolve(choice);
    return true;
  }

  async function handle(request, cb, isAppUrl) {
    if (!isAppUrl(request.frame?.url)) {
      cb();
      return;
    }
    const loopback = request.audioRequested && process.platform === "win32";
    const done = (video) => {
      if (!video) {
        cb();
        return;
      }
      cb(loopback ? { video, audio: "loopback" } : { video });
    };
    failure = null;
    const usePortal = portalPicks();
    const askedAt = performance.now();
    try {
      const gen = generation;
      const stale = () => gen !== generation || !request.frame || request.frame.isDestroyed?.();
      const portal = usePortal
        ? await desktopCapturer.getSources({
            types: ["screen", "window"],
            thumbnailSize: { width: 0, height: 0 },
          })
        : null;
      if (portal && portal.length <= 1) {
        done(stale() ? null : portal[0]);
        return;
      }
      const sources =
        portal ??
        (await getSources({
          types: ["screen", "window"],
          thumbnailSize: { width: 0, height: 0 },
        }));
      if (sources.length === 0) failure = "capture";
      if (stale() || sources.length === 0) {
        done(null);
        return;
      }
      const requestId = String(++nextId);
      const choice = new Promise((resolve) => {
        const timer = setTimeout(() => finish(requestId, null), PICK_TIMEOUT_MS);
        pending.set(requestId, { resolve, timer, sources, frame: request.frame });
      });
      request.frame.send(PICK_EVENT, {
        requestId,
        audio: loopback,
        sources: sources.map((s) => ({
          id: s.id,
          name: s.name,
          kind: s.id.startsWith("screen:") ? "screen" : "window",
          thumbnail: null,
          icon: null,
        })),
      });
      void sendThumbnails(request.frame, requestId);
      const sourceId = await choice;
      const p = sources.find((s) => s.id === sourceId);
      chosen = p ?? null;
      done(chosen);
    } catch {
      if (!usePortal) failure = "capture";
      else if (performance.now() - askedAt < NO_PICKER_MS) failure = "portal";
      cb();
    }
  }

  return {
    handle,
    cancelAll() {
      if (process.platform === "win32") loadNative()?.setCaptureTiming(false);
      generation++;
      chosen = null;
      stopCapture();
      for (const id of [...pending.keys()]) finish(id, null);
    },
    commands: {
      display_media_timing: ({ active }) => {
        if (process.platform !== "win32") return false;
        const native = loadNative();
        if (!native) return false;
        if (active) {
          const gpu = app.getGPUFeatureStatus();
          if (
            !native.windowsCaptureSupported() ||
            gpu.gpu_compositing !== "enabled" ||
            gpu.video_encode !== "enabled"
          )
            return false;
        }
        if (!native.setCaptureTiming(Boolean(active))) {
          console.warn("Windows may slow screen capture while Riftnet is hidden");
        }
        return true;
      },
      display_media_failure: () => failure,
      display_media_capture: (wanted, frame) => startCapture(chosen, wanted, frame),
      display_media_capture_rate: (wanted) => {
        setCaptureRate(wanted);
        return null;
      },
      display_media_capture_stop: () => {
        stopCapture();
        return null;
      },
      display_media_choose: ({ requestId, sourceId }) => {
        const p = pending.get(String(requestId));
        if (!p) return null;
        const valid = typeof sourceId === "string" && p.sources.some((s) => s.id === sourceId);
        finish(String(requestId), valid ? sourceId : null);
        return null;
      },
    },
  };
}
