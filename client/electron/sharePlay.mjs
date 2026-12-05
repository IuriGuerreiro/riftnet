import { createRequire } from "node:module";
import path from "node:path";

import { app, globalShortcut, screen } from "electron";

export const REVOKE_EVENT = "share-play://revoked";
const REVOKE_HOTKEY = "CommandOrControl+Shift+F12";

const native = loadNative();

function loadNative() {
  const file = app.isPackaged
    ? path.join(process.resourcesPath, "app.asar.unpacked", "native", "riftnet-native.node")
    : path.join(import.meta.dirname, "..", "native", "riftnet-native.node");
  try {
    return createRequire(import.meta.url)(file);
  } catch (e) {
    console.warn("share play: native addon unavailable", e);
    return null;
  }
}

function monitors() {
  return screen.getAllDisplays().map((d, i) => {
    const r =
      process.platform === "win32"
        ? screen.dipToScreenRect(null, d.bounds)
        : {
            x: Math.round(d.bounds.x * d.scaleFactor),
            y: Math.round(d.bounds.y * d.scaleFactor),
            width: Math.round(d.bounds.width * d.scaleFactor),
            height: Math.round(d.bounds.height * d.scaleFactor),
          };
    return { name: d.label || `Screen ${i + 1}`, rect: r };
  });
}

const sameRect = (a, b) =>
  a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

export function sharePlayCommands(emitRevoked) {
  const supported = native?.sharePlaySupported() ?? false;
  if (native)
    native.sharePlayStart((err, why) => {
      if (!err) emitRevoked(why);
    });

  function hotkey(on) {
    if (!on) {
      globalShortcut.unregister(REVOKE_HOTKEY);
      return;
    }
    if (globalShortcut.isRegistered(REVOKE_HOTKEY)) return;
    const ok = globalShortcut.register(REVOKE_HOTKEY, () => {
      native?.sharePlayRevoke();
      emitRevoked("hotkey");
    });
    if (!ok) throw new Error(`couldn't register ${REVOKE_HOTKEY}`);
  }

  function need() {
    if (!native || !supported) throw new Error("remote control isn't supported on this system");
    return native;
  }

  return {
    share_play_supported: () => supported,
    share_play_monitors: ({ width, height }) => {
      const list = monitors();
      const suggested =
        native?.sharePlaySuggest(
          list.map((m) => m.rect),
          width >>> 0,
          height >>> 0,
        ) ?? null;
      return { monitors: list, suggested };
    },
    share_play_approve: ({ controllerId, requestId, monitor, warningAcknowledged }) => {
      if (!warningAcknowledged)
        throw new Error("Read and acknowledge the Share Play warning first");
      const n = need();
      if (!monitors().some((m) => sameRect(m.rect, monitor)))
        throw new Error("that monitor is gone");
      hotkey(true);
      n.sharePlayApprove(String(controllerId), String(requestId), monitor);
      return null;
    },
    share_play_arm: async ({ grantId, controllerId, requestId }) => {
      const n = need();
      try {
        hotkey(true);
      } catch (e) {
        n.sharePlayRevoke();
        throw e;
      }
      await n.sharePlayArm(String(grantId), String(controllerId), String(requestId));
      return null;
    },
    share_play_revoke: () => {
      native?.sharePlayRevoke();
      hotkey(false);
      return null;
    },
    share_play_input: ({ sender, grantId, lossy, event }) => {
      try {
        need().sharePlayInput(String(sender), String(grantId), Boolean(lossy), event);
      } catch (e) {
        emitRevoked(e instanceof Error ? e.message : String(e));
        throw e;
      }
      return null;
    },
  };
}
