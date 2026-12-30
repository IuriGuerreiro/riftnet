import * as Notifications from "expo-notifications";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { http, secureStorage, useAuth } from "../api/session";

export type Preview = "full" | "sender" | "hidden";

interface PushPrefs {
  preview: Preview;
  setPreview: (preview: Preview) => void;
}

export const usePushPrefs = create<PushPrefs>()(
  persist((set) => ({ preview: "full", setPreview: (preview) => set({ preview }) }), {
    name: "push-prefs",
    storage: createJSONStorage(() => secureStorage),
  }),
);

async function createChannels() {
  const { HIGH, DEFAULT } = Notifications.AndroidImportance;
  await Notifications.setNotificationChannelAsync("messages", {
    name: "Messages",
    importance: HIGH,
  });
  await Notifications.setNotificationChannelAsync("friend_requests", {
    name: "Friend requests",
    importance: DEFAULT,
  });
}

export async function askPermission(): Promise<boolean> {
  await createChannels();
  const current = await Notifications.getPermissionsAsync();
  if (current.granted || !current.canAskAgain) return current.granted;
  return (await Notifications.requestPermissionsAsync()).granted;
}

const STEP_TIMEOUT_MS = 20_000;

let queue: Promise<unknown> = Promise.resolve();

// INVARIANT: registration changes run one at a time, or an old request could restore an old privacy choice.
function inOrder<T>(change: () => Promise<T>): Promise<T> {
  const run = queue.then(() => {
    let timer: ReturnType<typeof setTimeout>;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("timed out")), STEP_TIMEOUT_MS);
    });
    return Promise.race([change(), timeout]).finally(() => clearTimeout(timer));
  });
  queue = run.catch(() => null);
  return run;
}

let savedToken: string | null | undefined;

export const isLoggedIn = () => useAuth.getState().refreshToken !== null;

async function save(token: string, preview: Preview) {
  await http<undefined>("/me/push", { method: "PUT", body: { token, preview } });
  savedToken = token;
}

async function sync(preview: Preview) {
  if (!isLoggedIn()) return;
  if ((await Notifications.getPermissionsAsync()).granted) {
    await save((await Notifications.getDevicePushTokenAsync()).data as string, preview);
  } else if (savedToken !== null) {
    await http<undefined>("/me/push", { method: "DELETE" });
    savedToken = null;
  }
}

export function registerPhone(): Promise<void> {
  return inOrder(() => sync(usePushPrefs.getState().preview));
}

export function changePreview(preview: Preview): Promise<void> {
  return inOrder(async () => {
    await sync(preview);
    usePushPrefs.getState().setPreview(preview);
  });
}

export function onNewToken(report: (saved: Promise<void>) => void) {
  return Notifications.addPushTokenListener(({ data }) => {
    const saved = inOrder(async () => {
      if (!isLoggedIn() || data === savedToken) return;
      await save(data as string, usePushPrefs.getState().preview);
    });
    report(saved);
  });
}

export function forgetPhone(): Promise<void> {
  return inOrder(async () => {
    if (isLoggedIn()) return;
    savedToken = undefined;
    await Notifications.dismissAllNotificationsAsync();
    await Notifications.unregisterForNotificationsAsync();
  });
}
