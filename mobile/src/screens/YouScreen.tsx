import { useNavigation } from "@react-navigation/native";
import {
  Bell,
  Bot,
  ChevronRight,
  Info,
  KeyRound,
  LogOut,
  type LucideIcon,
  Mic,
  Pencil,
  Smile,
  UserRoundX,
} from "lucide-react-native";
import { useState } from "react";
import { Pressable, ScrollView, Switch, Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";

import { useLogout, useMe } from "../api/auth";
import { Avatar } from "../components/Avatar";
import { Button } from "../components/Button";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Screen, ScreenHeader } from "../components/Screen";
import { SectionLabel } from "../components/SectionLabel";
import { soon } from "../sample/soon";
import { useShell } from "../sample/store";
import { colors } from "../theme";

function Option({
  icon: Icon,
  label,
  value,
  danger = false,
  onPress = () => soon(label),
}: {
  icon: LucideIcon;
  label: string;
  value?: string;
  danger?: boolean;
  onPress?: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      style={styles.option}
      android_ripple={{ color: colors.surface2 }}
      onPress={onPress}
    >
      <Icon size={21} color={danger ? colors.danger : colors.brandText} />
      <Text style={[styles.label, danger && styles.danger]}>{label}</Text>
      {value !== undefined && <Text style={styles.value}>{value}</Text>}
      {!danger && <ChevronRight size={19} color={colors.muted} />}
    </Pressable>
  );
}

function PreviewSwitch({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <View style={styles.option}>
      <Text style={styles.label}>{label}</Text>
      <Switch
        accessibilityLabel={label}
        value={value}
        onValueChange={onChange}
        trackColor={{ true: colors.brand, false: colors.surface4 }}
        thumbColor={colors.text}
      />
    </View>
  );
}

function PreviewStates() {
  const { inCall, offline, noServers, set } = useShell();
  return (
    <View style={styles.section}>
      <SectionLabel>Preview states</SectionLabel>
      <PreviewSwitch label="In a call" value={inCall} onChange={(v) => set({ inCall: v })} />
      <PreviewSwitch
        label="Connection lost"
        value={offline}
        onChange={(v) => set({ offline: v })}
      />
      <PreviewSwitch label="No servers" value={noServers} onChange={(v) => set({ noServers: v })} />
    </View>
  );
}

export function YouScreen() {
  const navigation = useNavigation();
  const me = useMe();
  const logout = useLogout();
  const [confirming, setConfirming] = useState(false);

  return (
    <Screen header={<ScreenHeader title="You" />}>
      <ScrollView contentContainerStyle={styles.list}>
        <View style={styles.profile}>
          <Avatar id={me.id} name={me.name} size={76} presence="online" />
          <View style={styles.identity}>
            <Text style={styles.name} numberOfLines={1}>
              {me.name}
            </Text>
            <Text style={styles.value} numberOfLines={1}>
              @{me.username}
            </Text>
          </View>
        </View>
        <Button
          label="Edit profile"
          icon={Pencil}
          variant="secondary"
          style={styles.edit}
          onPress={() => soon("Edit profile")}
        />
        <Option icon={Smile} label="Status" value="Online" />
        <Option icon={KeyRound} label="Account" />
        <Option icon={UserRoundX} label="Blocked users" />
        <View style={styles.section}>
          <SectionLabel>App</SectionLabel>
          <Option icon={Mic} label="Voice and audio" />
          <Option
            icon={Bell}
            label="Notifications"
            onPress={() => navigation.navigate("Notifications")}
          />
          <Option icon={Info} label="About Riftnet" />
        </View>
        <View style={styles.section}>
          <SectionLabel>Developers</SectionLabel>
          <Option icon={Bot} label="Bots" />
        </View>
        <PreviewStates />
        <View style={styles.section}>
          <Option icon={LogOut} label="Log out" danger onPress={() => setConfirming(true)} />
        </View>
      </ScrollView>
      <ConfirmDialog
        visible={confirming}
        title="Log out?"
        text="You'll need your password to log back in."
        confirm="Log out"
        pending={logout.isPending}
        onConfirm={() => logout.mutate()}
        onCancel={() => setConfirming(false)}
      />
    </Screen>
  );
}

const styles = StyleSheet.create((theme) => ({
  list: { paddingBottom: 16 },
  profile: {
    minHeight: 116,
    paddingHorizontal: 20,
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
  },
  edit: { marginHorizontal: 20, marginBottom: 12 },
  identity: { flex: 1, gap: 2 },
  name: { color: theme.colors.text, fontFamily: theme.fonts.display, fontSize: 22 },
  section: {
    marginTop: 8,
    borderTopWidth: 1,
    borderTopColor: theme.colors.line,
  },
  option: {
    minHeight: 50,
    paddingHorizontal: 20,
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
  },
  label: { flex: 1, color: theme.colors.text, fontFamily: theme.fonts.medium, fontSize: 16 },
  value: { color: theme.colors.muted, fontFamily: theme.fonts.regular, fontSize: 15 },
  danger: { color: theme.colors.danger },
}));
