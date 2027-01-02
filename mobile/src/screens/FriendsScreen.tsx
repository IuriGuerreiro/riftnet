import { useNavigation } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import {
  Check,
  Gamepad2,
  MessageCircle,
  MonitorUp,
  Search,
  UserPlus,
  Volume2,
  X,
} from "lucide-react-native";
import { type ReactNode, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";

import { Avatar } from "../components/Avatar";
import { Button } from "../components/Button";
import { IconButton } from "../components/IconButton";
import { Pills } from "../components/Pills";
import { Screen, ScreenHeader } from "../components/Screen";
import { SectionLabel } from "../components/SectionLabel";
import type { RootParams } from "../navigation/types";
import { friends, type Person, received, sent } from "../sample/data";
import { soon } from "../sample/soon";
import { colors } from "../theme";

type Tab = RootParams["Friends"]["tab"];

const TABS = [
  { key: "friends", label: "Friends" },
  { key: "requests", label: "Requests", count: received.length },
] as const;

const ACTIVITY = { game: Gamepad2, screen: MonitorUp, voice: Volume2 };
const PRESENCE = { online: "Online", idle: "Idle", offline: "Offline" };

const online = friends.filter((f) => f.presence !== "offline");
const offline = friends.filter((f) => f.presence === "offline");

function PersonRow({
  person,
  detail,
  onPress,
  children,
}: {
  person: Person;
  detail?: string;
  onPress: () => void;
  children?: ReactNode;
}) {
  const Icon = detail === undefined && person.activity ? ACTIVITY[person.activity.kind] : null;
  return (
    <Pressable
      accessibilityRole="button"
      style={styles.row}
      android_ripple={{ color: colors.surface2 }}
      onPress={onPress}
    >
      <Avatar
        id={person.id}
        name={person.name}
        size={40}
        presence={detail === undefined ? person.presence : undefined}
      />
      <View style={styles.text}>
        <Text style={styles.name} numberOfLines={1}>
          {person.name}
        </Text>
        <View style={styles.detail}>
          {Icon && <Icon size={16} color={colors.muted} />}
          <Text style={styles.detailText} numberOfLines={1}>
            {detail ?? person.activity?.text ?? PRESENCE[person.presence]}
          </Text>
        </View>
      </View>
      {children}
    </Pressable>
  );
}

function FriendRow({ person }: { person: Person }) {
  const navigation = useNavigation();
  return (
    <PersonRow person={person} onPress={() => soon("Profile")}>
      <IconButton
        icon={MessageCircle}
        color={colors.muted}
        label={`Message ${person.name}`}
        onPress={() => navigation.navigate("Chat", { kind: "dm", id: person.id })}
      />
    </PersonRow>
  );
}

function Requests() {
  return (
    <>
      <SectionLabel>{`Received · ${received.length}`}</SectionLabel>
      {received.map((p) => (
        <PersonRow key={p.id} person={p} detail={`@${p.username}`} onPress={() => soon("Profile")}>
          <IconButton
            icon={X}
            color={colors.muted}
            label={`Decline ${p.name}`}
            onPress={() => soon("Decline")}
          />
          <IconButton
            icon={Check}
            color={colors.brandText}
            fill={colors.surface4}
            label={`Accept ${p.name}`}
            onPress={() => soon("Accept")}
          />
        </PersonRow>
      ))}
      <SectionLabel>{`Sent · ${sent.length}`}</SectionLabel>
      {sent.map((p) => (
        <PersonRow key={p.id} person={p} detail={`@${p.username}`} onPress={() => soon("Profile")}>
          <Button label="Cancel" variant="text" onPress={() => soon("Cancel request")} />
        </PersonRow>
      ))}
    </>
  );
}

export function FriendsScreen({ route }: NativeStackScreenProps<RootParams, "Friends">) {
  const [tab, setTab] = useState<Tab>(route.params.tab);
  return (
    <Screen
      header={
        <>
          <ScreenHeader
            title="Friends"
            actions={
              <>
                <IconButton icon={Search} label="Search" onPress={() => soon("Search")} />
                <IconButton icon={UserPlus} label="Add friend" onPress={() => soon("Add friend")} />
              </>
            }
          />
          <Pills tabs={TABS} value={tab} onChange={setTab} />
        </>
      }
    >
      <ScrollView key={tab} contentContainerStyle={styles.list}>
        {tab === "friends" && (
          <>
            <SectionLabel>{`Online · ${online.length}`}</SectionLabel>
            {online.map((p) => (
              <FriendRow key={p.id} person={p} />
            ))}
            <SectionLabel>{`Offline · ${offline.length}`}</SectionLabel>
            {offline.map((p) => (
              <FriendRow key={p.id} person={p} />
            ))}
          </>
        )}
        {tab === "requests" && <Requests />}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create((theme) => ({
  list: { paddingVertical: 8 },
  row: {
    minHeight: 60,
    paddingLeft: 16,
    paddingRight: 12,
    flexDirection: "row",
    alignItems: "center",
  },
  text: { flex: 1, marginLeft: 14, gap: 2 },
  name: { color: theme.colors.text, fontFamily: theme.fonts.semibold, fontSize: 16 },
  detail: { flexDirection: "row", alignItems: "center", gap: 6 },
  detailText: {
    flexShrink: 1,
    color: theme.colors.muted,
    fontFamily: theme.fonts.regular,
    fontSize: 14,
  },
}));
