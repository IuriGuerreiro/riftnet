import { create } from "zustand";

import { invoke, isDesktop } from "../../platform/desktop";
import { ElectronUpdate as Update, type ElectronUpdateMetadata } from "./electronUpdate";

export const desktopUpdatesEnabled = isDesktop && import.meta.env.VITE_DESKTOP_UPDATES === "1";

export type UpdateChannel = "stable" | "nightly";

const CHANNEL_KEY = "riftnet.updateChannel";

function savedChannel(): UpdateChannel | null {
  try {
    const value = localStorage.getItem(CHANNEL_KEY);
    return value === "stable" || value === "nightly" ? value : null;
  } catch {
    return null;
  }
}

function saveChannel(channel: UpdateChannel) {
  try {
    localStorage.setItem(CHANNEL_KEY, channel);
  } catch {
    return;
  }
}

function isNoRelease(result: unknown): boolean {
  return typeof result === "object" && result !== null && "noRelease" in result;
}

function toUpdate(metadata: unknown): Update | null {
  return metadata ? new Update(metadata as ElectronUpdateMetadata) : null;
}

type UpdateStatus =
  | { kind: "idle" | "checking" }
  | { kind: "current"; empty?: boolean }
  | { kind: "available"; update: Update }
  | { kind: "installing"; percent: number | null }
  | { kind: "installed"; restartFailed: boolean }
  | { kind: "failed"; message: string };

interface DesktopUpdates {
  status: UpdateStatus;
  buildChannel: UpdateChannel | null;
  channel: UpdateChannel | null;
  loadChannel: () => Promise<UpdateChannel>;
  setChannel: (channel: UpdateChannel) => void;
  checkForUpdate: (background?: boolean) => Promise<void>;
  dismiss: () => void;
  install: () => Promise<void>;
  restart: () => Promise<void>;
}

// WARN: a channel switch starts a new check, so answers from older checks are dropped.
let latestCheck = 0;

function releaseResource(update: Update) {
  void update.close().catch(() => {});
}

export const useDesktopUpdates = create<DesktopUpdates>()((set, get) => ({
  status: { kind: "idle" },
  buildChannel: null,
  channel: null,

  async loadChannel() {
    const { channel } = get();
    if (channel) return channel;
    const buildChannel = (await invoke("update_channel")) as UpdateChannel;
    const chosen = get().channel ?? savedChannel() ?? buildChannel;
    set({ buildChannel, channel: chosen });
    return chosen;
  },

  setChannel(channel) {
    if (channel === get().channel) return;
    saveChannel(channel);
    const { status } = get();
    if (status.kind === "installing" || status.kind === "installed") {
      set({ channel });
      return;
    }
    if (status.kind === "available") releaseResource(status.update);
    set({ channel, status: { kind: "idle" } });
    void get().checkForUpdate();
  },

  async checkForUpdate(background = false) {
    const { kind } = get().status;
    if (kind !== "idle" && kind !== "current" && kind !== "failed") return;

    const check = ++latestCheck;
    set({ status: { kind: "checking" } });
    try {
      const channel = await get().loadChannel();
      const result = await invoke("check_update", { channel });
      if (check === latestCheck && isNoRelease(result)) {
        set({ status: { kind: "current", empty: true } });
        return;
      }
      const update = isNoRelease(result) ? null : toUpdate(result);
      if (check !== latestCheck) {
        if (update) releaseResource(update);
        return;
      }
      set({ status: update ? { kind: "available", update } : { kind: "current" } });
    } catch {
      if (check !== latestCheck) return;
      set({
        status: background
          ? { kind: "idle" }
          : { kind: "failed", message: "Couldn’t check for updates. Try again." },
      });
    }
  },

  dismiss() {
    const { status } = get();
    if (status.kind === "available") releaseResource(status.update);
    else if (status.kind !== "failed") return;
    set({ status: { kind: "idle" } });
  },

  async install() {
    const { status } = get();
    if (status.kind !== "available") return;
    const { update } = status;
    let total: number | undefined;
    let received = 0;

    set({ status: { kind: "installing", percent: null } });
    try {
      await update.downloadAndInstall((event) => {
        if (get().status.kind !== "installing") return;
        switch (event.event) {
          case "Started":
            total = event.data.contentLength;
            break;
          case "Progress":
            received += event.data.chunkLength;
            if (total) {
              const percent = Math.min(99, Math.floor((received / total) * 100));
              set({ status: { kind: "installing", percent } });
            }
            break;
          case "Finished":
            set({ status: { kind: "installing", percent: 100 } });
            break;
        }
      });
      set({ status: { kind: "installed", restartFailed: false } });
    } catch {
      set({
        status: { kind: "failed", message: "Couldn’t install the update. Check again to retry." },
      });
    } finally {
      releaseResource(update);
    }
  },

  async restart() {
    if (get().status.kind !== "installed") return;
    try {
      await invoke("update_restart");
    } catch {
      set({ status: { kind: "installed", restartFailed: true } });
    }
  },
}));
