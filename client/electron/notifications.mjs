import { app, BrowserWindow, nativeImage, Notification } from "electron";

export const CLICK_EVENT = "notifications://click";

const MAX_TEXT = 256;
const MAX_TAG = 128;
const MAX_ICON = 256 * 1024;
const ICON_PREFIX = "data:image/png;base64,";

function iconFrom(value) {
  if (typeof value !== "string" || !value.startsWith(ICON_PREFIX) || value.length > MAX_ICON)
    return undefined;
  const image = nativeImage.createFromDataURL(value);
  return image.isEmpty() ? undefined : image;
}

const text = (value, max = MAX_TEXT) => (typeof value === "string" ? value.slice(0, max) : "");

// WARN: keep a reference to every shown notification; Electron drops click handlers on GC'd ones.
// WARN: never forget one on "close"; Windows emits it on timeout, while it's still in Action Center.
export function notificationCommands(emit) {
  const shown = new Map();

  function focusWindow() {
    const [win] = BrowserWindow.getAllWindows();
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  }

  function close(tag) {
    const n = shown.get(tag);
    if (!n) return;
    shown.delete(tag);
    n.close();
  }

  return {
    commands: {
      notification_supported: () => Notification.isSupported(),
      notification_show: ({ tag, title, body, icon, silent }) => {
        const key = text(tag, MAX_TAG);
        if (!key || !Notification.isSupported()) return false;
        close(key);
        const n = new Notification({
          title: text(title) || app.getName(),
          body: text(body),
          icon: iconFrom(icon),
          silent: silent === true,
        });
        n.on("click", () => {
          shown.delete(key);
          focusWindow();
          emit(CLICK_EVENT, key);
        });
        n.on("failed", (_event, error) => {
          console.error(`notification failed: ${error}`);
        });
        shown.set(key, n);
        n.show();
        return true;
      },
      notification_close: ({ tag }) => {
        close(text(tag, MAX_TAG));
        return null;
      },
    },
    release: () => {
      for (const n of shown.values()) n.close();
      shown.clear();
    },
  };
}
