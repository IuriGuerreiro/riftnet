import type { ReactNode } from "react";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";

export function SectionLabel({ children, action }: { children: string; action?: ReactNode }) {
  return (
    <View style={styles.root}>
      <Text style={styles.text} accessibilityRole="header">
        {children}
      </Text>
      {action}
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  root: {
    minHeight: 48,
    paddingLeft: 20,
    paddingRight: 8,
    flexDirection: "row",
    alignItems: "center",
  },
  text: {
    flex: 1,
    color: theme.colors.muted,
    fontFamily: theme.fonts.semibold,
    fontSize: 12,
    letterSpacing: 1.3,
    textTransform: "uppercase",
  },
}));
