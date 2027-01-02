import { useFocusEffect } from "@react-navigation/native";
import { useCallback } from "react";
import { BackHandler, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { StyleSheet } from "react-native-unistyles";

import { ConnectionBanner } from "../components/ConnectionBanner";
import { useNotificationTaps } from "../notifications/usePush";
import { servers } from "../sample/data";
import { useShell } from "../sample/store";
import { MessagesPanel } from "../shell/MessagesPanel";
import { ServerPanel } from "../shell/ServerPanel";
import { ServerRail } from "../shell/ServerRail";
import { CALL_ROW, USER_ROW, UserCard } from "../shell/UserCard";

export function MainScreen() {
  useNotificationTaps();
  const { top, bottom } = useSafeAreaInsets();
  const { serverId, inCall, noServers, set } = useShell();
  const server = noServers ? undefined : servers.find((s) => s.id === serverId);
  const cardBottom = bottom + 8;
  const bottomSpace = cardBottom + USER_ROW + (inCall ? CALL_ROW : 0) + 20;

  useFocusEffect(
    useCallback(() => {
      const listener = BackHandler.addEventListener("hardwareBackPress", () => {
        if (serverId === null) return false;
        set({ serverId: null });
        return true;
      });
      return () => listener.remove();
    }, [serverId, set]),
  );

  return (
    <View style={[styles.root, { paddingTop: top }]}>
      <ConnectionBanner />
      <View style={styles.columns}>
        <ServerRail bottomSpace={bottomSpace} />
        <View style={styles.panel}>
          {server ? (
            <ServerPanel key={server.id} server={server} bottomSpace={bottomSpace} />
          ) : (
            <MessagesPanel bottomSpace={bottomSpace} />
          )}
        </View>
      </View>
      <UserCard bottom={cardBottom} />
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  root: { flex: 1, backgroundColor: theme.colors.ink },
  columns: { flex: 1, flexDirection: "row" },
  panel: {
    flex: 1,
    overflow: "hidden",
    borderTopLeftRadius: 24,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.background,
  },
}));
