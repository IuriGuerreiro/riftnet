import { useNavigation } from "@react-navigation/native";
import * as Notifications from "expo-notifications";
import { useEffect } from "react";
import { AppState } from "react-native";

import { useAuth } from "../api/session";
import { useShell } from "../sample/store";
import { askPermission, forgetPhone, onNewToken, registerPhone, usePushPrefs } from "./push";

function report(saved: Promise<void>) {
  saved.catch((err: unknown) => {
    console.warn("Push registration failed", err);
  });
}

function register() {
  report(registerPhone(usePushPrefs.getState().preview));
}

export function usePushRegistration() {
  const userId = useAuth((s) => (s.user?.username ? s.user.id : undefined));
  useEffect(() => {
    if (userId === undefined) return;
    askPermission()
      .then(register)
      .catch((err: unknown) => {
        console.warn("Notifications are unavailable", err);
      });
    const token = onNewToken(report);
    const app = AppState.addEventListener("change", (state) => {
      if (state === "active") register();
    });
    return () => {
      token.remove();
      app.remove();
      forgetPhone().catch((err: unknown) => {
        console.warn("Push cleanup failed", err);
      });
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
