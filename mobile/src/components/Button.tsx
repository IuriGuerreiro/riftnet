import type { LucideIcon } from "lucide-react-native";
import { Pressable, type StyleProp, Text, type ViewStyle } from "react-native";
import { StyleSheet } from "react-native-unistyles";

import { colors } from "../theme";

export function Button({
  label,
  icon: Icon,
  onPress,
  variant = "primary",
  style,
}: {
  label: string;
  icon?: LucideIcon;
  onPress: () => void;
  variant?: "primary" | "secondary" | "text";
  style?: StyleProp<ViewStyle>;
}) {
  const color = variant === "primary" ? colors.onBrand : colors.brandText;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      android_ripple={{ color: colors.lineStrong }}
      style={[styles.root, styles[variant], style]}
    >
      {Icon && <Icon size={19} color={color} />}
      <Text style={[styles.label, { color }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create((theme) => ({
  root: {
    minHeight: 48,
    paddingHorizontal: 16,
    borderRadius: 14,
    overflow: "hidden",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  primary: { backgroundColor: theme.colors.brand },
  secondary: { backgroundColor: theme.colors.surface4 },
  text: { backgroundColor: "transparent" },
  label: { fontFamily: theme.fonts.semibold, fontSize: 15 },
}));
