import { relaunch } from "@tauri-apps/plugin-process";
import { Update as TauriUpdate } from "@tauri-apps/plugin-updater";
import { create } from "zustand";

import { invoke, isDesktop, isElectron } from "../../platform/desktop";
import { ElectronUpdate, type ElectronUpdateMetadata } from "./electronUpdate";

export const desktopUpdatesEnabled = isDesktop && import.meta.env.VITE_DESKTOP_UPDATES === "1";

type Update = TauriUpdate | ElectronUpdate;

export type UpdateChannel = "stable" | "nightly";

const CHANNEL_KEY = "riftnet.updateChannel";
const NO_RELEASE = "no-release";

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

type UpdateMetadata = ConstructorParameters<typeof TauriUpdate>[0];

function toUpdate(metadata: unknown): Update | null {
  if (!metadata) return null;
  return isElectron
    ? new ElectronUpdate(metadata as ElectronUpdateMetadata)
    : new TauriUpdate(metadata as UpdateMetadata);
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
      const update = toUpdate(await invoke("check_update", { channel, timeoutMs: 15_000 }));
      if (check !== latestCheck) {
        if (update) releaseResource(update);
        return;
      }
      set({ status: update ? { kind: "available", update } : { kind: "current" } });
    } catch (error) {
      if (check !== latestCheck) return;
      if (error === NO_RELEASE) {
        set({ status: { kind: "current", empty: true } });
        return;
      }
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
      await update.downloadAndInstall(
        (event) => {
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
        },
        { timeout: 15 * 60_000 },
      );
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
      if (isElectron) await invoke("update_restart");
      else await relaunch();
    } catch {
      set({ status: { kind: "installed", restartFailed: true } });
    }
  },
}));
