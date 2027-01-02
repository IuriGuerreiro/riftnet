import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";

export function Badge({ count }: { count: number }) {
  return (
    <View style={styles.badge}>
      <Text style={styles.count}>{count}</Text>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  badge: {
    minWidth: 18,
    height: 18,
    paddingHorizontal: 5,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.colors.dangerFill,
  },
  count: {
    color: theme.colors.onBrand,
    fontFamily: theme.fonts.semibold,
    fontSize: 12,
    lineHeight: 16,
  },
}));
