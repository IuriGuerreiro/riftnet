import path from "node:path";
import { pathToFileURL } from "node:url";

import {
  app,
  BrowserWindow,
  desktopCapturer,
  ipcMain,
  net,
  protocol,
  session,
  shell,
} from "electron";

import { REVOKE_EVENT, sharePlayCommands } from "./sharePlay.mjs";
import { updaterCommands } from "./updater.mjs";
import { voiceShortcutCommands } from "./voiceShortcut.mjs";

const DEV_ORIGIN =
  !app.isPackaged && process.env.ELECTRON_DEV_URL ? originOf(process.env.ELECTRON_DEV_URL) : null;
const DIST = path.join(import.meta.dirname, "..", "dist");
const APP_ORIGIN = "app://riftnet";

protocol.registerSchemesAsPrivileged([
  {
    scheme: "app",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
    },
  },
]);

if (process.platform === "linux") {
  app.commandLine.appendSwitch("enable-features", "WebRTCPipeWireCapturer");
}

// WARN: URL.origin is "null" for custom schemes like app://, so build it from protocol + host.
function originOf(url) {
  try {
    const u = new URL(url);
    return u.host ? `${u.protocol}//${u.host}` : null;
  } catch {
    return null;
  }
}

function isAppUrl(url) {
  const origin = originOf(url ?? "");
  return origin !== null && origin === (DEV_ORIGIN ?? APP_ORIGIN);
}

function emit(event, payload) {
  for (const win of BrowserWindow.getAllWindows()) win.webContents.send(event, payload);
}

let commands = {};
let sharePlay = null;
let voiceShortcut = null;

function registerCommands() {
  sharePlay = sharePlayCommands((why) => {
    emit(REVOKE_EVENT, why);
  });
  voiceShortcut = voiceShortcutCommands(emit);
  commands = { ...sharePlay.commands, ...voiceShortcut.commands, ...updaterCommands(emit) };
}

ipcMain.handle("riftnet:invoke", (event, cmd, args) => {
  if (!isAppUrl(event.senderFrame?.url)) throw new Error("Untrusted sender");
  const fn = Object.hasOwn(commands, cmd) ? commands[cmd] : undefined;
  if (!fn) throw new Error(`Unknown command: ${String(cmd)}`);
  return fn(args ?? {});
});

function setupMedia() {
  const ses = session.defaultSession;
  const allowed = new Set([
    "media",
    "display-capture",
    "notifications",
    "clipboard-sanitized-write",
    "fullscreen",
  ]);
  const grant = (permission, url) =>
    isAppUrl(url) ? allowed.has(permission) : permission === "fullscreen";

  // WARN: judge the requesting frame, not the window; chat embeds are third-party iframes.
  ses.setPermissionRequestHandler((_wc, permission, cb, details) => {
    cb(grant(permission, details.requestingUrl));
  });
  ses.setPermissionCheckHandler((_wc, permission, requestingOrigin) =>
    grant(permission, requestingOrigin),
  );

  ses.setDisplayMediaRequestHandler((request, cb) => {
    if (!isAppUrl(request.frame?.url)) {
      cb({});
      return;
    }
    const types = process.platform === "linux" ? ["screen", "window"] : ["screen"];
    desktopCapturer
      .getSources({ types, thumbnailSize: { width: 0, height: 0 } })
      .then((sources) => {
        const pick = sources.find((s) => s.id.startsWith("screen:")) ?? sources[0];
        if (!pick) {
          cb({});
          return;
        }
        const loopback = request.audioRequested && process.platform === "win32";
        cb(loopback ? { video: pick, audio: "loopback" } : { video: pick });
      })
      .catch(() => {
        cb({});
      });
  });
}

function createWindow() {
  const win = new BrowserWindow({
    title: "Riftnet",
    width: 1200,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(import.meta.dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (!isAppUrl(url)) {
      e.preventDefault();
      if (/^https?:/.test(url)) void shell.openExternal(url);
    }
  });

  const release = () => {
    sharePlay?.release();
    voiceShortcut?.release();
  };
  win.webContents.on("did-start-navigation", (details) => {
    if (details.isMainFrame && !details.isSameDocument) release();
  });
  win.webContents.on("render-process-gone", release);
  win.on("closed", release);

  void win.loadURL(DEV_ORIGIN ?? `${APP_ORIGIN}/`);
}

function serveDist() {
  protocol.handle("app", (req) => {
    const url = new URL(req.url);
    if (url.host !== "riftnet") return new Response("Not found", { status: 404 });
    let pathname;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      return new Response("Bad request", { status: 400 });
    }
    const file = path.normalize(path.join(DIST, pathname));
    const inside = file.startsWith(DIST + path.sep);
    const target = inside && path.extname(file) ? file : path.join(DIST, "index.html");
    return net.fetch(pathToFileURL(target).toString());
  });
}

if (app.requestSingleInstanceLock()) {
  app.on("second-instance", () => {
    const [win] = BrowserWindow.getAllWindows();
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  void app.whenReady().then(() => {
    if (!DEV_ORIGIN) serveDist();
    registerCommands();
    setupMedia();
    createWindow();
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on("will-quit", () => {
    sharePlay?.stop();
    voiceShortcut?.release();
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
} else {
  app.quit();
}
