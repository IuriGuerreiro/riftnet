import path from "node:path";
import { pathToFileURL } from "node:url";

import { app, BrowserWindow, ipcMain, net, protocol, safeStorage, session, shell } from "electron";

import { firewallCommands } from "./firewall.mjs";
import { applyGraphicsPreference, graphicsCommands } from "./graphics.mjs";
import { notificationCommands } from "./notifications.mjs";
import { oauthCommands } from "./oauth.mjs";
import { screenPicker } from "./screenPicker.mjs";
import { sessionHandler } from "./session.mjs";
import { REVOKE_EVENT, sharePlayCommands } from "./sharePlay.mjs";
import { updaterCommands } from "./updater.mjs";
import { voiceShortcutCommands } from "./voiceShortcut.mjs";

const DEV_ORIGIN =
  !app.isPackaged && process.env.ELECTRON_DEV_URL ? originOf(process.env.ELECTRON_DEV_URL) : null;
const DIST = path.join(import.meta.dirname, "..", "dist");
const APP_ORIGIN = "app://riftnet";
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src * data: blob:",
  "media-src * data: blob:",
  "font-src 'self' data:",
  "connect-src *",
  "frame-src https:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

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

function features(key, names) {
  const current = app.commandLine.getSwitchValue(key);
  app.commandLine.appendSwitch(key, [current, ...names].filter(Boolean).join(","));
}

if (process.platform === "win32") {
  applyGraphicsPreference();
  features("enable-features", [
    "AllowWgcScreenCapturer",
    "MediaFoundationVideoEncodeAccelerator",
    "MediaFoundationD3DVideoProcessing",
    "MediaFoundationSharedImageEncode",
  ]);
  features("disable-features", [
    "D3D12VideoEncodeAccelerator",
    "D3D12VideoDecoder",
    "ForceSoftwareForLowResolutions",
  ]);
}

if (process.platform === "linux") {
  features("enable-features", ["WebRTCPipeWireCapturer", "AcceleratedVideoEncoder"]);
  features("disable-features", ["ForceSoftwareForLowResolutions"]);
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
let notifications = null;
let oauth = null;
const picker = screenPicker();

function registerCommands() {
  sharePlay = sharePlayCommands((why) => {
    emit(REVOKE_EVENT, why);
  });
  voiceShortcut = voiceShortcutCommands(emit);
  notifications = notificationCommands(emit);
  oauth = oauthCommands((url) => shell.openExternal(url));
  commands = {
    ...notifications.commands,
    ...oauth.commands,
    ...sharePlay.commands,
    ...voiceShortcut.commands,
    ...updaterCommands(emit),
    ...firewallCommands(),
    ...graphicsCommands(),
    ...picker.commands,
  };
}

ipcMain.handle("riftnet:invoke", (event, cmd, args) => {
  if (!isAppUrl(event.senderFrame?.url)) throw new Error("Untrusted sender");
  const fn = Object.hasOwn(commands, cmd) ? commands[cmd] : undefined;
  if (!fn) throw new Error(`Unknown command: ${String(cmd)}`);
  return fn(args ?? {}, event.senderFrame);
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
    void picker.handle(request, cb, isAppUrl);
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

  if (!DEV_ORIGIN) {
    const handler = sessionHandler(
      win.webContents,
      path.join(app.getPath("userData"), "session.bin"),
      safeStorage,
    );
    ipcMain.on("riftnet:session", handler);
    win.once("closed", () => ipcMain.off("riftnet:session", handler));
  }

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
    notifications?.release();
    oauth?.release();
    picker.cancelAll();
  };
  win.webContents.on("did-start-navigation", (details) => {
    if (details.isMainFrame && !details.isSameDocument) release();
  });
  win.webContents.on("render-process-gone", release);
  win.on("closed", release);

  void win.loadURL(DEV_ORIGIN ?? `${APP_ORIGIN}/`);
}

function serveDist() {
  protocol.handle("app", async (req) => {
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
    const res = await net.fetch(pathToFileURL(target).toString());
    const headers = new Headers(res.headers);
    headers.set("Content-Security-Policy", CSP);
    if (!target.endsWith(".html")) return new Response(res.body, { status: res.status, headers });
    const meta = `<meta http-equiv="Content-Security-Policy" content="${CSP}">`;
    const html = (await res.text()).replace("<head>", `<head>${meta}`);
    return new Response(html, { status: res.status, headers });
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

  if (process.platform === "win32")
    app.setAppUserModelId(
      app.getName() === "Riftnet Dev" ? "app.riftnet.desktop.dev" : "app.riftnet.desktop",
    );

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
    sharePlay?.release();
    voiceShortcut?.release();
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
} else {
  app.quit();
}
