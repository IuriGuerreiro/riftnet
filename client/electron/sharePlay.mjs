import { BrowserWindow, dialog, globalShortcut, screen } from "electron";

import { loadNative } from "./native.mjs";

export const REVOKE_EVENT = "share-play://revoked";
const APPROVAL_TTL_MS = 30_000;
const REVOKE_HOTKEY = "CommandOrControl+Shift+F12";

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
  let running = false;
  let session = 0;
  let unarmedTimer;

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

  // INVARIANT: the native worker hooks the system mouse, so it only runs from approval to release.
  function start() {
    if (running) return;
    const current = session;
    native.sharePlayStart((err, why) => {
      if (err || current !== session) return;
      release();
      emitRevoked(why);
    });
    running = true;
  }

  function release() {
    session++;
    clearTimeout(unarmedTimer);
    hotkey(false);
    if (!running) return;
    running = false;
    native.sharePlayStop();
  }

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
    share_play_approve: async ({ controllerId, requestId, monitor, warningAcknowledged }) => {
      if (!warningAcknowledged)
        throw new Error("Read and acknowledge the Share Play warning first");
      const n = need();
      if (!monitors().some((m) => sameRect(m.rect, monitor)))
        throw new Error("that monitor is gone");
      const options = {
        type: "warning",
        buttons: ["Deny", "Allow control"],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
        title: "Share Play",
        message: "Let someone control your mouse and keyboard?",
        detail: "Press Ctrl+Shift+F12 at any time to take control back.",
      };
      const asked = session;
      const win = BrowserWindow.getFocusedWindow();
      const { response } = await (win
        ? dialog.showMessageBox(win, options)
        : dialog.showMessageBox(options));
      if (response !== 1) throw new Error("Share Play request denied");
      if (asked !== session) throw new Error("Share Play request ended");
      start();
      clearTimeout(unarmedTimer);
      unarmedTimer = setTimeout(release, APPROVAL_TTL_MS);
      n.sharePlayApprove(String(controllerId), String(requestId), monitor);
      return null;
    },
    share_play_arm: async ({ grantId, controllerId, requestId }) => {
      const n = need();
      if (!running) throw new Error("Share Play request ended");
      const current = session;
      try {
        hotkey(true);
        await n.sharePlayArm(String(grantId), String(controllerId), String(requestId));
      } catch (e) {
        if (current === session) release();
        throw e;
      }
      if (current !== session) throw new Error("Share Play request ended");
      clearTimeout(unarmedTimer);
      return null;
    },
    share_play_revoke: () => {
      release();
      return null;
    },
    share_play_input: ({ sender, grantId, lossy, event }) => {
      if (!running) return null;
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

  return { commands, release };
}
