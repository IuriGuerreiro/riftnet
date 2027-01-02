import { useNavigation } from "@react-navigation/native";
import { ArrowLeft } from "lucide-react-native";
import type { ReactNode } from "react";
import { Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { StyleSheet } from "react-native-unistyles";

import { ConnectionBanner } from "./ConnectionBanner";
import { IconButton } from "./IconButton";

export function Screen({ header, children }: { header: ReactNode; children: ReactNode }) {
  const { top, bottom } = useSafeAreaInsets();
  return (
    <View style={[styles.root, { paddingTop: top, paddingBottom: bottom }]}>
      {header}
      <ConnectionBanner />
      <View style={styles.body}>{children}</View>
    </View>
  );
}

export function ScreenHeader({ title, actions }: { title: string; actions?: ReactNode }) {
  const navigation = useNavigation();
  return (
    <View style={styles.header}>
      <IconButton icon={ArrowLeft} label="Back" onPress={() => navigation.goBack()} />
      <Text style={styles.title} accessibilityRole="header" numberOfLines={1}>
        {title}
      </Text>
      {actions}
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  root: { flex: 1, backgroundColor: theme.colors.background },
  body: { flex: 1 },
  header: {
    minHeight: 56,
    paddingHorizontal: 4,
    gap: 4,
    flexDirection: "row",
    alignItems: "center",
  },
  title: {
    flex: 1,
    color: theme.colors.text,
    fontFamily: theme.fonts.display,
    fontSize: 20,
  },
}));
