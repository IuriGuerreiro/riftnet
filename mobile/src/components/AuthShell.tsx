import type { ReactNode } from "react";
import { Image, KeyboardAvoidingView, ScrollView, Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";

import mark from "../../assets/mark.png";

export function AuthShell({
  title,
  subtitle,
  footer,
  children,
}: {
  title: string;
  subtitle: string;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <KeyboardAvoidingView behavior="padding" style={styles.root}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.brand}>
          <Image source={mark} style={styles.mark} accessibilityIgnoresInvertColors />
          <Text style={styles.brandName}>Riftnet</Text>
        </View>
        <View style={styles.body}>
          <Text style={styles.title} accessibilityRole="header">
            {title}
          </Text>
          <Text style={styles.subtitle}>{subtitle}</Text>
          <View style={styles.content}>{children}</View>
          {footer !== undefined && <View style={styles.footer}>{footer}</View>}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create((theme, rt) => ({
  root: { flex: 1, backgroundColor: theme.colors.background },
  scroll: {
    flexGrow: 1,
    paddingTop: rt.insets.top + theme.space(6),
    paddingBottom: rt.insets.bottom + theme.space(6),
    paddingHorizontal: theme.space(6),
  },
  brand: { flexDirection: "row", alignItems: "center", gap: theme.space(2) },
  mark: { width: 32, height: 32 },
  brandName: { color: theme.colors.foreground, fontSize: 18, fontWeight: "700" },
  body: { flex: 1, justifyContent: "center", paddingVertical: theme.space(10) },
  title: { color: theme.colors.foreground, fontSize: 28, fontWeight: "600" },
  subtitle: { color: theme.colors.muted, fontSize: 14, marginTop: theme.space(2) },
  content: { marginTop: theme.space(8), gap: theme.space(5) },
  footer: { marginTop: theme.space(8), alignItems: "center" },
}));
