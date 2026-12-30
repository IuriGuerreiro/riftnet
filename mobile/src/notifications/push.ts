import * as Notifications from "expo-notifications";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { http, secureStorage } from "../api/session";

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

let currentToken: string | null = null;

export async function registerPhone(preview: Preview) {
  const { granted } = await Notifications.getPermissionsAsync();
  if (!granted) return;
  await saveToken((await Notifications.getDevicePushTokenAsync()).data as string, preview);
}

async function saveToken(token: string, preview: Preview) {
  currentToken = token;
  await http<undefined>("/me/push", { method: "PUT", body: { token, preview } });
}

// WARN: getDevicePushTokenAsync also fires this listener, so calling it in here would loop forever.
export function onNewToken(save: (saved: Promise<void>) => void) {
  return Notifications.addPushTokenListener(({ data }) => {
    if (data !== currentToken) save(saveToken(data as string, usePushPrefs.getState().preview));
  });
}

export async function forgetPhone() {
  await Notifications.dismissAllNotificationsAsync();
  await Notifications.unregisterForNotificationsAsync();
}
