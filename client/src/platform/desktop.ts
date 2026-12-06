interface RiftnetBridge {
  invoke(cmd: string, args?: Record<string, unknown>): Promise<unknown>;
  on(event: string, cb: (payload: unknown) => void): () => void;
}

declare global {
  interface Window {
    riftnet?: RiftnetBridge;
  }
}

function bridge(): RiftnetBridge | undefined {
  return typeof window === "undefined" ? undefined : window.riftnet;
}

export const isDesktop = bridge() !== undefined;

export function invoke(cmd: string, args?: Record<string, unknown>): Promise<unknown> {
  const b = bridge();
  if (!b) return Promise.reject(new Error("Not running in the desktop app"));
  return b.invoke(cmd, args).catch((e: unknown) => {
    const message = e instanceof Error ? e.message : String(e);
    throw new Error(message.replace(/^Error invoking remote method '[^']*': (Error: )?/, ""));
  });
}

export function listen(event: string, cb: (payload: unknown) => void): Promise<() => void> {
  const b = bridge();
  if (!b) return Promise.reject(new Error("Not running in the desktop app"));
  return Promise.resolve(b.on(event, cb));
}
