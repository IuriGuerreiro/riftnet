import * as Notifications from "expo-notifications";
import * as TaskManager from "expo-task-manager";

import { forgetPhone, isLoggedIn } from "./push";

const CLEAR_TASK = "clear-read-notifications";

Notifications.setNotificationHandler({
  handleNotification: () =>
    Promise.resolve({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
});

// WARN: Android draws our data-only pushes itself only while the app is in the background.
Notifications.addNotificationReceivedListener(({ request }) => {
  const { identifier, trigger, content } = request;
  if (!trigger || !("type" in trigger) || trigger.type !== "push" || !content.title) return;
  if (!isLoggedIn()) return;
  const { title, body, data } = content;
  Notifications.scheduleNotificationAsync({
    identifier,
    content: { title, body, data },
    trigger: { channelId: data?.channelId as string },
  }).catch((err: unknown) => {
    console.warn("Showing a notification failed", err);
  });
});

// INVARIANT: defined at module load, or a push that arrives while the app is closed finds no task.
TaskManager.defineTask<Notifications.NotificationTaskPayload>(CLEAR_TASK, async ({ data }) => {
  if ("actionIdentifier" in data) return;
  if (!isLoggedIn()) {
    await forgetPhone();
    return;
  }
  const { kind, tag } = data.data;
  if (kind === "clear" && typeof tag === "string") {
    await Notifications.dismissNotificationAsync(tag);
  }
});

Notifications.registerTaskAsync(CLEAR_TASK).catch((err: unknown) => {
  console.warn("Clearing read notifications is off", err);
});
