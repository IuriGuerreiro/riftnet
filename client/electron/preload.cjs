const { contextBridge, ipcRenderer } = require("electron");

const EVENTS = new Set([
  "voice://push-to-talk",
  "share-play://revoked",
  "updates://progress",
  "display-media://pick",
  "display-media://thumbnails",
  "display-media://cancel",
]);

contextBridge.exposeInMainWorld("riftnet", {
  invoke: (cmd, args) => ipcRenderer.invoke("riftnet:invoke", cmd, args),
  on: (event, cb) => {
    if (!EVENTS.has(event)) throw new Error(`Unknown event: ${event}`);
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on(event, handler);
    return () => ipcRenderer.removeListener(event, handler);
  },
});
