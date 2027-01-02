import type { Session } from "../api/types";

export interface SharedTexture {
  getVideoFrame(): VideoFrame;
}

interface RiftnetBridge {
  session?: { load(): Session | null; save(value: Session | null): boolean | null };
  windows?: boolean;
  linux?: boolean;
  onTexture?(cb: (texture: SharedTexture) => void): void;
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

export const windowsDesktop = bridge()?.windows === true;
export const linuxDesktop = bridge()?.linux === true;
export const isDesktop = bridge() !== undefined;
export const onTexture = windowsDesktop ? bridge()?.onTexture?.bind(bridge()) : undefined;

export function invoke(cmd: string, args?: Record<string, unknown>): Promise<unknown> {
  const b = bridge();
  if (!b) return Promise.reject(new Error("Not running in the desktop app"));
  return b.invoke(cmd, args);
}

export function listen(event: string, cb: (payload: unknown) => void): Promise<() => void> {
  const b = bridge();
  if (!b) return Promise.reject(new Error("Not running in the desktop app"));
  return Promise.resolve(b.on(event, cb));
}
