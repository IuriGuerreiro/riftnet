interface RiftnetBridge {
  invoke(cmd: string, args?: Record<string, unknown>): Promise<unknown>;
  on(event: string, cb: (payload: unknown) => void): () => void;
}

declare global {
  interface Window {
    riftnet?: RiftnetBridge;
  }
}

export const isElectron = typeof window !== "undefined" && "riftnet" in window;
export const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
export const isDesktop = isElectron || isTauri;

export async function invoke(cmd: string, args?: Record<string, unknown>): Promise<unknown> {
  if (window.riftnet) return window.riftnet.invoke(cmd, args);
  const core = await import("@tauri-apps/api/core");
  return core.invoke(cmd, args);
}

export async function listen(event: string, cb: (payload: unknown) => void): Promise<() => void> {
  if (window.riftnet) return window.riftnet.on(event, cb);
  const { listen } = await import("@tauri-apps/api/event");
  return listen(event, ({ payload }) => {
    cb(payload);
  });
}
