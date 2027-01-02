import { useNavigation } from "@react-navigation/native";
import { ArrowLeft } from "lucide-react-native";
import type { ReactNode } from "react";
import { KeyboardAvoidingView, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { StyleSheet } from "react-native-unistyles";

import { IconButton } from "../../components/IconButton";

export function AuthScreen({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
}) {
  const navigation = useNavigation();
  const { top, bottom } = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView
      behavior="padding"
      keyboardVerticalOffset={-bottom}
      style={[styles.root, { paddingTop: top, paddingBottom: bottom }]}
    >
      <View style={styles.header}>
        {navigation.canGoBack() && (
          <IconButton icon={ArrowLeft} label="Back" onPress={() => navigation.goBack()} />
        )}
      </View>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.intro}>
          <Text style={styles.title} accessibilityRole="header">
            {title}
          </Text>
          <Text style={styles.subtitle}>{subtitle}</Text>
        </View>
        {children}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create((theme) => ({
  root: { flex: 1, backgroundColor: theme.colors.background },
  header: { height: 56, paddingHorizontal: 4, justifyContent: "center", alignItems: "flex-start" },
  content: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 24, gap: 20 },
  intro: { marginBottom: 4, gap: 6 },
  title: {
    color: theme.colors.text,
    fontFamily: theme.fonts.display,
    fontSize: 26,
    textAlign: "center",
  },
  subtitle: {
    color: theme.colors.muted,
    fontFamily: theme.fonts.regular,
    fontSize: 16,
    lineHeight: 22,
    textAlign: "center",
  },
}));
