import type { ComponentType } from "react";
import { ActivityIndicator, Pressable, type StyleProp, Text, type ViewStyle } from "react-native";
import { StyleSheet } from "react-native-unistyles";

import { colors } from "../theme";

export function Button({
  label,
  icon: Icon,
  onPress,
  variant = "primary",
  pending = false,
  style,
}: {
  label: string;
  icon?: ComponentType<{ size?: number; color?: string }>;
  onPress: () => void;
  variant?: "primary" | "secondary" | "danger" | "text";
  pending?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const color = variant === "primary" || variant === "danger" ? colors.onBrand : colors.brandText;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ busy: pending, disabled: pending }}
      disabled={pending}
      onPress={onPress}
      android_ripple={{ color: colors.lineStrong }}
      style={[styles.root, styles[variant], pending && styles.pending, style]}
    >
      {pending && <ActivityIndicator size="small" color={color} />}
      {Icon && !pending && <Icon size={19} color={color} />}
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
  danger: { backgroundColor: theme.colors.dangerFill },
  text: { backgroundColor: "transparent" },
  pending: { opacity: 0.7 },
  label: { fontFamily: theme.fonts.semibold, fontSize: 15 },
}));
