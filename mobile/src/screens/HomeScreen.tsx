import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";

import { useAuth, useLogout } from "../api/auth";
import { SubmitButton } from "../components/form";

export function HomeScreen() {
  const user = useAuth((s) => s.user);
  const logout = useLogout();

  return (
    <View style={styles.screen}>
      <Text style={styles.title}>Hi, {user?.display_name ?? `@${user?.username ?? ""}`}</Text>
      <Text style={styles.muted}>You're logged in. Chats come next.</Text>
      <SubmitButton pending={logout.isPending} onPress={() => logout.mutate()}>
        {logout.isPending ? "Logging out" : "Log out"}
      </SubmitButton>
    </View>
  );
}

const styles = StyleSheet.create((theme, rt) => ({
  screen: {
    flex: 1,
    backgroundColor: theme.colors.background,
    paddingTop: rt.insets.top + theme.space(8),
    paddingHorizontal: theme.space(6),
    gap: theme.space(4),
  },
  title: { color: theme.colors.foreground, fontSize: 28, fontWeight: "600" },
  muted: { color: theme.colors.muted, fontSize: 14 },
}));
