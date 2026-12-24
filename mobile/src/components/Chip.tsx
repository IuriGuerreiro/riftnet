import type { LucideIcon } from "lucide-react-native";
import { Pressable, type StyleProp, Text, View, type ViewStyle } from "react-native";
import { StyleSheet } from "react-native-unistyles";

import { colors } from "../theme";

export function Chip({
  icon: Icon,
  label,
  text,
  count = 0,
  brand = false,
  style,
  onPress,
}: {
  icon: LucideIcon;
  label: string;
  text?: string;
  count?: number;
  brand?: boolean;
  style?: StyleProp<ViewStyle>;
  onPress: () => void;
}) {
  return (
    <View style={style}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={count > 0 ? `${label}, ${count} new` : label}
        hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
        android_ripple={{ color: colors.lineStrong }}
        style={[styles.root, brand && styles.brand]}
        onPress={onPress}
      >
        <Icon size={18} strokeWidth={2.3} color={brand ? colors.onBrand : colors.text} />
        {text !== undefined && <Text style={styles.text}>{text}</Text>}
      </Pressable>
      {count > 0 && (
        <View style={styles.badge} pointerEvents="none">
          <Text style={styles.count}>{count}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  root: {
    height: 36,
    minWidth: 36,
    borderRadius: 11,
    overflow: "hidden",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    backgroundColor: theme.colors.surface2,
  },
  brand: { backgroundColor: theme.colors.brand },
  text: { color: theme.colors.text, fontFamily: theme.fonts.semibold, fontSize: 14 },
  badge: {
    position: "absolute",
    top: -6,
    right: -6,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 4,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: theme.colors.background,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.colors.dangerFill,
  },
  count: {
    color: theme.colors.onBrand,
    fontFamily: theme.fonts.semibold,
    fontSize: 11,
    lineHeight: 14,
  },
}));
