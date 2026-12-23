import { useNavigation } from "@react-navigation/native";
import { AudioLines, Bell, ChevronDown, Mic, MicOff, PhoneOff } from "lucide-react-native";
import { Pressable, Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";

import { Avatar } from "../components/Avatar";
import { IconButton } from "../components/IconButton";
import { me } from "../sample/data";
import { soon } from "../sample/soon";
import { useShell } from "../sample/store";
import { colors } from "../theme";

export const USER_ROW = 60;
export const CALL_ROW = 54;

export function CallRow() {
  const { muted, set } = useShell();
  return (
    <View style={styles.call}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Open call, Review room"
        android_ripple={{ color: colors.surface4 }}
        style={styles.callOpen}
        onPress={() => soon("Call screen")}
      >
        <AudioLines size={22} color={colors.success} />
        <View style={styles.text}>
          <Text style={styles.callState}>{muted ? "Muted" : "Voice connected"}</Text>
          <Text style={styles.status} numberOfLines={1}>
            Review room / Northline
          </Text>
        </View>
      </Pressable>
      <IconButton
        icon={muted ? MicOff : Mic}
        label={muted ? "Unmute" : "Mute"}
        color={muted ? colors.danger : colors.text}
        onPress={() => set({ muted: !muted })}
      />
      <IconButton
        icon={PhoneOff}
        label="Leave call"
        color={colors.danger}
        onPress={() => set({ inCall: false, muted: false })}
      />
    </View>
  );
}

export function UserCard({ bottom }: { bottom: number }) {
  const navigation = useNavigation();
  const inCall = useShell((s) => s.inCall);
  return (
    <View style={[styles.card, { bottom }]}>
      {inCall && <CallRow />}
      <View style={styles.user}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${me.name}, Online, open profile and settings`}
          android_ripple={{ color: colors.surface4 }}
          style={styles.open}
          onPress={() => navigation.navigate("You")}
        >
          <Avatar
            id={me.id}
            name={me.name}
            size={42}
            presence={me.presence}
            edge={colors.surface3}
          />
          <View style={styles.text}>
            <View style={styles.nameLine}>
              <Text style={styles.name} numberOfLines={1}>
                {me.name}
              </Text>
              <ChevronDown size={16} color={colors.text} />
            </View>
            <Text style={styles.status}>Online</Text>
          </View>
        </Pressable>
        <IconButton icon={Bell} label="Notifications" onPress={() => soon("Notifications")} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  card: {
    position: "absolute",
    left: 12,
    right: 12,
    borderRadius: 18,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: theme.colors.lineStrong,
    backgroundColor: theme.colors.surface3,
    elevation: 10,
  },
  user: { height: USER_ROW, paddingRight: 6, flexDirection: "row", alignItems: "center" },
  open: {
    flex: 1,
    height: USER_ROW,
    paddingLeft: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  text: { flex: 1 },
  nameLine: { flexDirection: "row", alignItems: "center", gap: 4 },
  name: { color: theme.colors.text, fontFamily: theme.fonts.semibold, fontSize: 16 },
  status: { color: theme.colors.muted, fontFamily: theme.fonts.regular, fontSize: 13 },
  call: {
    height: CALL_ROW,
    paddingRight: 6,
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.lineStrong,
  },
  callOpen: {
    flex: 1,
    height: CALL_ROW,
    paddingLeft: 20,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  callState: { color: theme.colors.success, fontFamily: theme.fonts.semibold, fontSize: 15 },
}));
