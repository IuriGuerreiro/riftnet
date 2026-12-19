const { contextBridge, ipcRenderer } = require("electron");

const EVENTS = new Set([
  "voice://push-to-talk",
  "share-play://revoked",
  "updates://progress",
  "display-media://pick",
  "display-media://thumbnails",
  "display-media://cancel",
  "notifications://click",
]);

contextBridge.exposeInMainWorld("riftnet", {
  windows: process.platform === "win32",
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
