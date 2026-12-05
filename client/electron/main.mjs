import path from "node:path";
import { pathToFileURL } from "node:url";

import {
  app,
  BrowserWindow,
  desktopCapturer,
  globalShortcut,
  ipcMain,
  net,
  protocol,
  session,
  shell,
} from "electron";

import { REVOKE_EVENT, sharePlayCommands } from "./sharePlay.mjs";

const DEV_URL = process.env.ELECTRON_DEV_URL;
const DIST = path.join(import.meta.dirname, "..", "dist");

const APP_ORIGIN = "app://riftnet";
protocol.registerSchemesAsPrivileged([
  {
    scheme: "app",
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
  },
]);

if (process.platform === "linux") {
  app.commandLine.appendSwitch("enable-features", "WebRTCPipeWireCapturer");
}

function emit(event, payload) {
  for (const win of BrowserWindow.getAllWindows()) win.webContents.send(event, payload);
}

let commands = {};

function registerCommands() {
  commands = {
    ...sharePlayCommands((why) => emit(REVOKE_EVENT, why)),
    voice_shortcut: ({ key }) => {
      if (key) throw new Error("Not supported in this build yet");
      return null;
    },
  };
}

ipcMain.handle("riftnet:invoke", (event, cmd, args) => {
  if (!isAppUrl(event.senderFrame?.url ?? "")) throw new Error("Untrusted sender");
  const fn = Object.hasOwn(commands, cmd) ? commands[cmd] : undefined;
  if (!fn) throw new Error(`Unknown command: ${String(cmd)}`);
  return fn(args ?? {});
});

function isAppUrl(url) {
  if (DEV_URL) return url.startsWith(DEV_URL);
  return url === APP_ORIGIN || url.startsWith(`${APP_ORIGIN}/`);
}

function setupMedia() {
  const ses = session.defaultSession;
  const allowed = new Set([
    "media",
    "display-capture",
    "notifications",
    "clipboard-sanitized-write",
    "fullscreen",
  ]);
  ses.setPermissionRequestHandler((wc, permission, cb) => {
    cb(allowed.has(permission) && isAppUrl(wc.getURL()));
  });
  ses.setPermissionCheckHandler(
    (wc, permission) => allowed.has(permission) && isAppUrl(wc?.getURL() ?? ""),
  );

  ses.setDisplayMediaRequestHandler(
    (_request, cb) => {
      desktopCapturer
        .getSources({ types: ["screen", "window"] })
        .then((sources) => {
          const pick = sources.find((s) => s.id.startsWith("screen:")) ?? sources[0];
          if (!pick) return cb({});
          cb({ video: pick, audio: process.platform === "win32" ? "loopback" : undefined });
        })
        .catch(() => cb({}));
    },
    { useSystemPicker: true },
  );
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

  if (DEV_URL) void win.loadURL(DEV_URL);
  else void win.loadURL(`${APP_ORIGIN}/`);
}

if (!app.requestSingleInstanceLock()) app.quit();

app.on("second-instance", () => {
  const [win] = BrowserWindow.getAllWindows();
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});

function serveDist() {
  protocol.handle("app", (req) => {
    const { pathname } = new URL(req.url);
    const file = path.normalize(path.join(DIST, decodeURIComponent(pathname)));
    const inside = file.startsWith(DIST + path.sep);
    const target = inside && path.extname(file) ? file : path.join(DIST, "index.html");
    return net.fetch(pathToFileURL(target).toString());
  });
}

void app.whenReady().then(() => {
  if (!DEV_URL) serveDist();
  registerCommands();
  setupMedia();
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("will-quit", () => {
  globalShortcut.unregisterAll();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
