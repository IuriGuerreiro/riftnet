import { createRequire } from "node:module";
import path from "node:path";

import { app, globalShortcut, screen } from "electron";

export const REVOKE_EVENT = "share-play://revoked";
const REVOKE_HOTKEY = "CommandOrControl+Shift+F12";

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

function physicalRect(d) {
  const width = Math.round(d.bounds.width * d.scaleFactor);
  const height = Math.round(d.bounds.height * d.scaleFactor);
  if (process.platform === "win32") return screen.dipToScreenRect(null, d.bounds);
  // WARN: X11 places screens in pixels; DIP bounds × scale is wrong with mixed scaling.
  const origin = d.nativeOrigin ?? {
    x: Math.round(d.bounds.x * d.scaleFactor),
    y: Math.round(d.bounds.y * d.scaleFactor),
  };
  return { x: origin.x, y: origin.y, width, height };
}

function monitors() {
  return screen
    .getAllDisplays()
    .map((d, i) => ({ name: d.label || `Screen ${i + 1}`, rect: physicalRect(d) }));
}

const sameRect = (a, b) =>
  a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

export function sharePlayCommands(emitRevoked) {
  const native = loadNative();
  const supported = native?.sharePlaySupported() ?? false;

  function hotkey(on) {
    if (!on) {
      if (globalShortcut.isRegistered(REVOKE_HOTKEY)) globalShortcut.unregister(REVOKE_HOTKEY);
      return;
    }
    if (globalShortcut.isRegistered(REVOKE_HOTKEY)) return;
    const ok = globalShortcut.register(REVOKE_HOTKEY, () => {
      release();
      emitRevoked("hotkey");
    });
    if (!ok) throw new Error(`couldn't register ${REVOKE_HOTKEY}`);
  }

  function release() {
    native?.sharePlayRevoke();
    hotkey(false);
  }

  native?.sharePlayStart((err, why) => {
    if (err) return;
    hotkey(false);
    emitRevoked(why);
  });

  function need() {
    if (!native || !supported) throw new Error("remote control isn't supported on this system");
    return native;
  }

  const commands = {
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
      try {
        n.sharePlayApprove(String(controllerId), String(requestId), monitor);
      } catch (e) {
        release();
        throw e;
      }
      return null;
    },
    share_play_arm: async ({ grantId, controllerId, requestId }) => {
      const n = need();
      try {
        hotkey(true);
        await n.sharePlayArm(String(grantId), String(controllerId), String(requestId));
      } catch (e) {
        release();
        throw e;
      }
      return null;
    },
    share_play_revoke: () => {
      release();
      return null;
    },
    share_play_input: ({ sender, grantId, lossy, event }) => {
      if (!native || !supported) return null;
      try {
        native.sharePlayInput(String(sender), String(grantId), Boolean(lossy), event);
      } catch (e) {
        release();
        emitRevoked(e instanceof Error ? e.message : String(e));
        throw e;
      }
      return null;
    },
  };

  return {
    commands,
    release,
    stop() {
      hotkey(false);
      native?.sharePlayStop();
    },
  };
}
