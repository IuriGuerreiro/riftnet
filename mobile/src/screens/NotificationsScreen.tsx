import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Notifications from "expo-notifications";
import { Check } from "lucide-react-native";
import { useEffect } from "react";
import { AppState, Linking, Pressable, ScrollView, Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";

import { errorText } from "../api/errors";
import { Button } from "../components/Button";
import { Screen, ScreenHeader } from "../components/Screen";
import { SectionLabel } from "../components/SectionLabel";
import { type Preview, registerPhone, usePushPrefs } from "../notifications/push";
import { colors } from "../theme";

const PREVIEWS: { value: Preview; label: string; detail: string }[] = [
  { value: "full", label: "Name and message", detail: "Who wrote, and what they said" },
  { value: "sender", label: "Name only", detail: "Who wrote, without the message" },
  { value: "hidden", label: "Nothing", detail: "Only that something new came in" },
];

const PERMISSION = ["notification-permission"];

function usePermission() {
  const qc = useQueryClient();
  useEffect(() => {
    const app = AppState.addEventListener("change", (state) => {
      if (state === "active") void qc.invalidateQueries({ queryKey: PERMISSION });
    });
    return () => app.remove();
  }, [qc]);
  return useQuery({
    queryKey: PERMISSION,
    queryFn: () => Notifications.getPermissionsAsync(),
    networkMode: "always",
  });
}

export function NotificationsScreen() {
  const permission = usePermission();
  const preview = usePushPrefs((s) => s.preview);
  const save = useMutation({
    mutationFn: registerPhone,
    onSuccess: (_, next) => usePushPrefs.getState().setPreview(next),
  });
  const selected = save.isPending ? save.variables : preview;

  return (
    <Screen header={<ScreenHeader title="Notifications" />}>
      <ScrollView contentContainerStyle={styles.list}>
        {permission.data?.granted === false && (
          <View style={styles.off}>
            <Text style={styles.label}>Notifications are off for Riftnet</Text>
            <Text style={styles.detail}>Turn them on in your phone's settings.</Text>
            <Button label="Open settings" onPress={() => void Linking.openSettings()} />
          </View>
        )}
        <SectionLabel>What notifications show</SectionLabel>
        <View accessibilityRole="radiogroup">
          {PREVIEWS.map(({ value, label, detail }) => (
            <Pressable
              key={value}
              accessibilityRole="radio"
              accessibilityState={{ checked: value === selected, disabled: save.isPending }}
              disabled={save.isPending}
              style={styles.option}
              android_ripple={{ color: colors.surface2 }}
              onPress={() => save.mutate(value)}
            >
              <View style={styles.text}>
                <Text style={styles.label}>{label}</Text>
                <Text style={styles.detail}>{detail}</Text>
              </View>
              {value === selected && <Check size={21} color={colors.brandText} />}
            </Pressable>
          ))}
        </View>
        {save.isError && (
          <Text style={styles.error} accessibilityRole="alert">
            {errorText(save.error)}
          </Text>
        )}
        <Text style={styles.note}>
          Notifications travel through Google. With “Name only” or “Nothing”, Google never gets your
          message text.
        </Text>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create((theme) => ({
  list: { paddingBottom: 16 },
  off: {
    margin: 16,
    padding: 16,
    gap: 8,
    borderRadius: 16,
    backgroundColor: theme.colors.surface2,
  },
  option: {
    minHeight: 64,
    paddingHorizontal: 20,
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
  },
  text: { flex: 1, gap: 2 },
  label: { color: theme.colors.text, fontFamily: theme.fonts.medium, fontSize: 16 },
  detail: { color: theme.colors.muted, fontFamily: theme.fonts.regular, fontSize: 14 },
  error: {
    paddingHorizontal: 20,
    paddingTop: 8,
    color: theme.colors.danger,
    fontFamily: theme.fonts.regular,
    fontSize: 14,
  },
  note: {
    paddingHorizontal: 20,
    paddingTop: 12,
    color: theme.colors.muted,
    fontFamily: theme.fonts.regular,
    fontSize: 14,
    lineHeight: 20,
  },
}));
