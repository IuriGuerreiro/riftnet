import { Pressable, Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";

export function Pills<T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: readonly { key: T; label: string; count?: number }[];
  value: T;
  onChange: (key: T) => void;
}) {
  return (
    <View style={styles.root} accessibilityRole="tablist">
      {tabs.map(({ key, label, count = 0 }) => {
        const active = key === value;
        return (
          <Pressable
            key={key}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            hitSlop={6}
            onPress={() => onChange(key)}
            style={[styles.pill, active && styles.active]}
          >
            <Text style={[styles.label, active && styles.activeLabel]}>
              {count > 0 ? `${label} · ${count}` : label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  root: { paddingHorizontal: 16, paddingVertical: 8, flexDirection: "row", gap: 8 },
  pill: {
    height: 36,
    paddingHorizontal: 16,
    borderRadius: 18,
    justifyContent: "center",
    backgroundColor: theme.colors.surface2,
  },
  active: { backgroundColor: theme.colors.brand },
  label: { color: theme.colors.muted, fontFamily: theme.fonts.semibold, fontSize: 14 },
  activeLabel: { color: theme.colors.onBrand },
}));
