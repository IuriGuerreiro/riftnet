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

function bridge(): RiftnetBridge | undefined {
  return typeof window === "undefined" ? undefined : window.riftnet;
}

export async function invoke(cmd: string, args?: Record<string, unknown>): Promise<unknown> {
  const b = bridge();
  if (b) return b.invoke(cmd, args);
  const core = await import("@tauri-apps/api/core");
  return core.invoke(cmd, args);
}

export async function listen(event: string, cb: (payload: unknown) => void): Promise<() => void> {
  const b = bridge();
  if (b) return b.on(event, cb);
  const { listen } = await import("@tauri-apps/api/event");
  return listen(event, ({ payload }) => {
    cb(payload);
  });
}
