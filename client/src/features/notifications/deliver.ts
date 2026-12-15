import { create } from "zustand";

import { invoke, isDesktop, listen } from "@/platform/desktop";

import { notificationIcon } from "./icon";
import type { NotificationSpec, Target } from "./policy";

export const CLICK_EVENT = "notifications://click";
const MAX_TOASTS = 3;

export type Permission = "granted" | "denied" | "default" | "unsupported";

export function osPermission(): Permission {
  if (isDesktop) return "granted";
  if (typeof Notification === "undefined" || !window.isSecureContext) return "unsupported";
  return Notification.permission;
}

export async function requestOsPermission(): Promise<Permission> {
  if (isDesktop || osPermission() === "unsupported") return osPermission();
  return Notification.requestPermission();
}

interface ToastState {
  toasts: NotificationSpec[];
  show: (spec: NotificationSpec) => void;
  dismiss: (tag: string) => void;
  clear: () => void;
}

export const useToasts = create<ToastState>()((set) => ({
  toasts: [],
  show: (spec) =>
    set((s) => ({
      toasts: [...s.toasts.filter((t) => t.tag !== spec.tag), spec].slice(-MAX_TOASTS),
    })),
  dismiss: (tag) => set((s) => ({ toasts: s.toasts.filter((t) => t.tag !== tag) })),
  clear: () => set({ toasts: [] }),
}));

export interface OsDelivery {
  show: (spec: NotificationSpec, silent: boolean) => void;
  close: (tag: string) => void;
}

export function createOsDelivery(onClick: (target: Target) => void): OsDelivery & {
  stop: () => void;
} {
  const targets = new Map<string, Target>();
  const web = new Map<string, Notification>();
  let unlisten: (() => void) | undefined;
  let stopped = false;

  const clicked = (tag: string) => {
    const target = targets.get(tag);
    targets.delete(tag);
    if (target) onClick(target);
  };

  if (isDesktop) {
    void listen(CLICK_EVENT, (tag) => {
      if (typeof tag === "string") clicked(tag);
    }).then((off) => {
      if (stopped) off();
      else unlisten = off;
    });
  }

  return {
    show: (spec, silent) => {
      targets.set(spec.tag, spec.target);
      void (spec.userId ? notificationIcon(spec.userId) : Promise.resolve(null)).then((icon) => {
        if (stopped || targets.get(spec.tag) !== spec.target) return;
        if (isDesktop) {
          void invoke("notification_show", {
            tag: spec.tag,
            title: spec.title,
            body: spec.body,
            icon,
            silent,
          }).catch(() => targets.delete(spec.tag));
          return;
        }
        if (osPermission() !== "granted") return;
        web.get(spec.tag)?.close();
        const n = new Notification(spec.title, {
          body: spec.body,
          tag: spec.tag,
          icon: icon ?? undefined,
          silent,
        });
        n.addEventListener("click", () => {
          window.focus();
          n.close();
          clicked(spec.tag);
        });
        n.addEventListener("close", () => {
          if (web.get(spec.tag) === n) web.delete(spec.tag);
        });
        web.set(spec.tag, n);
      });
    },
    close: (tag) => {
      targets.delete(tag);
      if (isDesktop) void invoke("notification_close", { tag }).catch(() => {});
      web.get(tag)?.close();
      web.delete(tag);
    },
    stop: () => {
      stopped = true;
      unlisten?.();
      for (const n of web.values()) n.close();
      web.clear();
      targets.clear();
    },
  };
}
