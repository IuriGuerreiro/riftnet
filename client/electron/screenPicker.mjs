import { desktopCapturer } from "electron";

export const PICK_EVENT = "display-media://pick";
const PICK_TIMEOUT_MS = 120_000;

// WARN: on Wayland the xdg portal shows its own picker; a second in-app picker would double-prompt.
function portalPicks() {
  return (
    process.platform === "linux" &&
    (process.env.XDG_SESSION_TYPE === "wayland" ||
      (!process.env.XDG_SESSION_TYPE && Boolean(process.env.WAYLAND_DISPLAY)))
  );
}

const SOURCES_TIMEOUT_MS = 5_000;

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

// WARN: thumbnail capture can hang on some X servers; fall back to a list without thumbnails.
async function getSources(options) {
  const sources = await withTimeout(desktopCapturer.getSources(options));
  if (sources) return sources;
  const plain = await withTimeout(
    desktopCapturer.getSources({ ...options, thumbnailSize: { width: 0, height: 0 } }),
  );
  if (plain) return plain;
  throw new Error("desktopCapturer.getSources timed out");
}

export function screenPicker() {
  const pending = new Map();
  let nextId = 0;

  function finish(requestId, choice) {
    const p = pending.get(requestId);
    if (!p) return false;
    pending.delete(requestId);
    clearTimeout(p.timer);
    p.resolve(choice);
    return true;
  }

  async function handle(request, cb, isAppUrl) {
    if (!isAppUrl(request.frame?.url)) {
      cb({});
      return;
    }
    const loopback = request.audioRequested && process.platform === "win32";
    const done = (video) => {
      cb(!video ? {} : loopback ? { video, audio: "loopback" } : { video });
    };
    try {
      if (portalPicks()) {
        const [source] = await getSources({
          types: ["screen", "window"],
          thumbnailSize: { width: 0, height: 0 },
        });
        done(source);
        return;
      }
      const sources = await getSources({
        types: ["screen", "window"],
        thumbnailSize: { width: 320, height: 180 },
        fetchWindowIcons: true,
      });
      if (sources.length === 0) {
        done(null);
        return;
      }
      const requestId = String(++nextId);
      const choice = new Promise((resolve) => {
        const timer = setTimeout(() => finish(requestId, null), PICK_TIMEOUT_MS);
        pending.set(requestId, { resolve, timer, sources });
      });
      request.frame.send(PICK_EVENT, {
        requestId,
        audio: loopback,
        sources: sources.map((s) => ({
          id: s.id,
          name: s.name,
          kind: s.id.startsWith("screen:") ? "screen" : "window",
          thumbnail: s.thumbnail.isEmpty() ? null : s.thumbnail.toDataURL(),
          icon: s.appIcon && !s.appIcon.isEmpty() ? s.appIcon.toDataURL() : null,
        })),
      });
      const sourceId = await choice;
      const p = sources.find((s) => s.id === sourceId);
      done(p ?? null);
    } catch {
      cb({});
    }
  }

  return {
    handle,
    cancelAll() {
      for (const id of [...pending.keys()]) finish(id, null);
    },
    commands: {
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
