import type { HttpOptions } from "@riftnet/client-shared/http";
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

export const isLoggedIn = () => useAuth.getState().refreshToken !== null;

function oneAtATime() {
  let last: Promise<unknown> = Promise.resolve();
  return <T>(change: () => Promise<T>): Promise<T> => {
    const run = last.then(change);
    last = run.catch(() => null);
    return run;
  };
}

const changeChannels = oneAtATime();
const changeRegistration = oneAtATime();

// SAFETY: Expo shows a push with an unknown channel on this one, so blocking it hides them.
async function blockFallbackChannel() {
  await Notifications.setNotificationChannelAsync(
    "expo_notifications_fallback_notification_channel",
    { name: "Unused", importance: Notifications.AndroidImportance.NONE },
  );
}

async function hidePushes() {
  if (isLoggedIn()) return;
  await blockFallbackChannel();
  await Notifications.deleteNotificationChannelAsync("messages");
  await Notifications.deleteNotificationChannelAsync("friend_requests");
}

async function createChannels() {
  if (!isLoggedIn()) return;
  const { HIGH, DEFAULT } = Notifications.AndroidImportance;
  await blockFallbackChannel();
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
  const current = await Notifications.getPermissionsAsync();
  if (current.granted || !current.canAskAgain) return current.granted;
  return (await Notifications.requestPermissionsAsync()).granted;
}

const REQUEST_TIMEOUT_MS = 20_000;

let savedToken: string | null | undefined;

async function send(opts: HttpOptions) {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), REQUEST_TIMEOUT_MS);
  try {
    await http<undefined>("/me/push", { ...opts, signal: abort.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function save(token: string, preview: Preview) {
  await send({ method: "PUT", body: { token, preview } });
  savedToken = token;
}

async function sync(preview: Preview, newToken?: string) {
  if (!isLoggedIn()) return;
  if ((await Notifications.getPermissionsAsync()).granted) {
    const token = newToken ?? ((await Notifications.getDevicePushTokenAsync()).data as string);
    await save(token, preview);
    await changeChannels(createChannels);
  } else if (savedToken !== null) {
    await send({ method: "DELETE" });
    await Notifications.unregisterForNotificationsAsync();
    savedToken = null;
  }
}

export function registerPhone(): Promise<void> {
  return changeRegistration(() => sync(usePushPrefs.getState().preview));
}

export function changePreview(preview: Preview): Promise<void> {
  return changeRegistration(async () => {
    await sync(preview);
    usePushPrefs.getState().setPreview(preview);
  });
}

// WARN: fetching the token fires this listener too, so it must use the one it got or it loops forever.
export function onNewToken(report: (saved: Promise<void>) => void) {
  return Notifications.addPushTokenListener(({ data }) => {
    const saved = changeRegistration(async () => {
      if (data !== savedToken) await sync(usePushPrefs.getState().preview, data as string);
    });
    report(saved);
  });
}

export async function forgetPhone(): Promise<void> {
  await changeChannels(hidePushes);
  await changeRegistration(async () => {
    if (isLoggedIn()) return;
    savedToken = undefined;
    await Notifications.dismissAllNotificationsAsync();
    await Notifications.unregisterForNotificationsAsync();
  });
}
