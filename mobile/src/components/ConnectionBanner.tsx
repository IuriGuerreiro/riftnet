import { WifiOff } from "lucide-react-native";
import { Pressable, Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";

import { useShell } from "../sample/store";
import { colors } from "../theme";

export function ConnectionBanner() {
  const { offline, set } = useShell();
  if (!offline) return null;
  return (
    <View style={styles.root} accessibilityLiveRegion="polite">
      <WifiOff size={19} color={colors.background} />
      <Text style={styles.text}>Connection lost</Text>
      <Pressable
        accessibilityRole="button"
        style={styles.action}
        onPress={() => set({ offline: false })}
      >
        <Text style={styles.actionText}>Reconnect</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  root: {
    minHeight: 48,
    paddingLeft: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: theme.colors.warning,
  },
  text: {
    flex: 1,
    color: theme.colors.background,
    fontFamily: theme.fonts.semibold,
    fontSize: 15,
  },
  action: { minHeight: 48, paddingHorizontal: 16, justifyContent: "center" },
  actionText: { color: theme.colors.background, fontFamily: theme.fonts.semibold, fontSize: 15 },
}));
