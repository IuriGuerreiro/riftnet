import type { LucideIcon } from "lucide-react-native";
import { Pressable } from "react-native";
import { StyleSheet } from "react-native-unistyles";

import { colors } from "../theme";

export function IconButton({
  icon: Icon,
  label,
  onPress,
  color = colors.text,
  fill,
  disabled = false,
  size = 22,
}: {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  color?: string;
  fill?: string;
  disabled?: boolean;
  size?: number;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      android_ripple={{ color: colors.surface4, borderless: fill === undefined, radius: 24 }}
      style={[
        styles.root,
        fill !== undefined && { backgroundColor: fill },
        disabled && styles.disabled,
      ]}
    >
      <Icon size={size} color={color} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: {
    width: 48,
    height: 48,
    borderRadius: 24,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  disabled: { opacity: 0.45 },
});
