import { useNavigation } from "@react-navigation/native";
import * as Notifications from "expo-notifications";
import { useEffect } from "react";
import { AppState } from "react-native";

import { useAuth } from "../api/session";
import { useShell } from "../sample/store";
import { askPermission, forgetPhone, onNewToken, registerPhone } from "./push";

function report(saved: Promise<void>) {
  saved.catch((err: unknown) => {
    console.warn("Push registration failed", err);
  });
}

function whenOpened(task: () => void) {
  return AppState.addEventListener("change", (state) => {
    if (state === "active") task();
  });
}

export function usePushRegistration() {
  const loggedOut = useAuth((s) => s.refreshToken === null);
  const userId = useAuth((s) => (s.user?.username ? s.user.id : undefined));

  // SAFETY: logging out offline can't tell the server, so a logged-out phone keeps dropping its token.
  useEffect(() => {
    if (!loggedOut) return;
    const forget = () => report(forgetPhone());
    forget();
    const app = whenOpened(forget);
    return () => app.remove();
  }, [loggedOut]);

  useEffect(() => {
    if (userId === undefined) return;
    const register = () => report(registerPhone());
    askPermission()
      .then(register)
      .catch((err: unknown) => {
        console.warn("Notifications are unavailable", err);
      });
    const token = onNewToken(report);
    const app = whenOpened(register);
    return () => {
      token.remove();
      app.remove();
    };
  }, [userId]);
}

export function useNotificationTaps() {
  const navigation = useNavigation();
  const response = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!response) return;
    Notifications.clearLastNotificationResponse();
    if (response.notification.request.content.data?.kind === "friend_request") {
      navigation.navigate("Friends", { tab: "requests" });
    } else {
      useShell.getState().set({ serverId: null });
      navigation.navigate("Main", undefined, { pop: true });
    }
  }, [response, navigation]);
}
