const { contextBridge, ipcRenderer, sharedTexture } = require("electron");

const EVENTS = new Set([
  "voice://push-to-talk",
  "share-play://revoked",
  "updates://progress",
  "display-media://pick",
  "display-media://thumbnails",
  "display-media://cancel",
  "display-media://ended",
  "notifications://click",
]);

let onTexture = null;
sharedTexture?.setSharedTextureReceiver(async ({ importedSharedTexture }) => {
  try {
    onTexture?.(importedSharedTexture);
  } finally {
    importedSharedTexture.release();
  }
});

contextBridge.exposeInMainWorld("riftnet", {
  session:
    process.isMainFrame &&
    globalThis.location.protocol === "app:" &&
    globalThis.location.host === "riftnet"
      ? {
          load: () => ipcRenderer.sendSync("riftnet:session", "load"),
          save: (value) => ipcRenderer.sendSync("riftnet:session", "save", value),
        }
      : undefined,
  windows: process.platform === "win32",
  linux: process.platform === "linux",
  onTexture: (cb) => {
    onTexture = cb;
  },
  invoke: (cmd, args) =>
    ipcRenderer.invoke("riftnet:invoke", cmd, args).catch((e) => {
      const message = e instanceof Error ? e.message : String(e);
      throw new Error(message.replace(/^Error invoking remote method '[^']*': (Error: )?/, ""));
    }),
  on: (event, cb) => {
    if (!EVENTS.has(event)) throw new Error(`Unknown event: ${event}`);
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on(event, handler);
    return () => ipcRenderer.removeListener(event, handler);
  },
});
