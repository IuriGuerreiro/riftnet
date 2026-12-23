import { useNavigation } from "@react-navigation/native";
import {
  ChevronDown,
  ChevronRight,
  Hash,
  Megaphone,
  Search,
  UserPlus,
  Volume2,
} from "lucide-react-native";
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";

import { Avatar } from "../components/Avatar";
import { Chip } from "../components/Chip";
import { type Channel, me, personById, type Server } from "../sample/data";
import { soon } from "../sample/soon";
import { useShell } from "../sample/store";
import { colors } from "../theme";

const ICONS = { announcement: Megaphone, text: Hash, voice: Volume2 };

function ChannelRow({ channel }: { channel: Channel }) {
  const navigation = useNavigation();
  const { inCall, channelId, set } = useShell();
  const Icon = ICONS[channel.kind];
  const selected = channel.id === channelId;
  const unread = channel.unread !== undefined;
  const joinable = channel.id === "review-room";
  const joined = joinable && inCall;
  const bright = unread || selected || joined;
  const members = (channel.memberIds ?? []).filter((id) => joined || id !== me.id);

  function open() {
    if (channel.kind !== "voice") {
      set({ channelId: channel.id });
      navigation.navigate("Chat", { kind: "channel", id: channel.id });
    } else if (joinable && !inCall) set({ inCall: true });
    else soon("Voice channel");
  }

  return (
    <View>
      {unread && <View style={styles.pip} />}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={unread ? `${channel.name}, unread` : channel.name}
        accessibilityState={{ selected }}
        android_ripple={{ color: colors.surface4 }}
        style={[styles.channel, selected && styles.selected]}
        onPress={open}
      >
        <Icon size={19} strokeWidth={2.2} color={bright ? colors.text : colors.subtle} />
        <Text style={[styles.channelName, bright && styles.bright]} numberOfLines={1}>
          {channel.name}
        </Text>
        {typeof channel.unread === "number" && (
          <View style={styles.badge}>
            <Text style={styles.count}>{channel.unread}</Text>
          </View>
        )}
      </Pressable>
      {members.map((id) => {
        const person = personById(id);
        return (
          <View key={id} style={styles.member}>
            <Avatar
              id={id}
              name={person.name}
              size={24}
              ring={joined && id === "mira" ? colors.success : undefined}
            />
            <Text style={styles.memberName} numberOfLines={1}>
              {person.name}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

function Category({ name, channels }: { name: string; channels: Channel[] }) {
  const [open, setOpen] = useState(true);
  const Icon = open ? ChevronDown : ChevronRight;
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        style={styles.category}
        onPress={() => setOpen(!open)}
      >
        <Text style={styles.categoryName}>{name}</Text>
        <Icon size={14} strokeWidth={2.5} color={colors.muted} />
      </Pressable>
      {channels
        .filter((c) => open || c.unread !== undefined)
        .map((c) => (
          <ChannelRow key={c.id} channel={c} />
        ))}
    </View>
  );
}

export function ServerPanel({ server, bottomSpace }: { server: Server; bottomSpace: number }) {
  const top = server.channels.filter((c) => c.kind === "announcement");
  const text = server.channels.filter((c) => c.kind === "text");
  const voice = server.channels.filter((c) => c.kind === "voice");
  return (
    <ScrollView
      contentContainerStyle={{ paddingBottom: bottomSpace }}
      showsVerticalScrollIndicator={false}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${server.name}, server options`}
        style={styles.title}
        onPress={() => soon("Server options")}
      >
        <Text style={styles.titleText} numberOfLines={1}>
          {server.name}
        </Text>
        <ChevronRight size={18} strokeWidth={2.5} color={colors.muted} />
      </Pressable>
      <View style={styles.actions}>
        <Chip
          icon={Search}
          label="Search"
          text="Search"
          style={styles.grow}
          onPress={() => soon("Search")}
        />
        <Chip icon={UserPlus} label="Invite people" onPress={() => soon("Invites")} />
      </View>
      <View style={styles.rule} />
      {top.map((c) => (
        <ChannelRow key={c.id} channel={c} />
      ))}
      <Category name="Text Channels" channels={text} />
      {voice.length > 0 && <Category name="Voice Channels" channels={voice} />}
    </ScrollView>
  );
}

const styles = StyleSheet.create((theme) => ({
  grow: { flex: 1 },
  title: {
    paddingTop: 16,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  titleText: {
    flexShrink: 1,
    color: theme.colors.text,
    fontFamily: theme.fonts.display,
    fontSize: 20,
  },
  actions: { paddingHorizontal: 16, paddingTop: 12, flexDirection: "row", gap: 10 },
  rule: { height: 1, margin: 16, marginBottom: 10, backgroundColor: theme.colors.line },
  category: {
    minHeight: 44,
    paddingTop: 10,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  categoryName: { color: theme.colors.muted, fontFamily: theme.fonts.semibold, fontSize: 14 },
  channel: {
    minHeight: 40,
    marginHorizontal: 8,
    paddingHorizontal: 8,
    borderRadius: 10,
    overflow: "hidden",
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  selected: { backgroundColor: theme.colors.surface3 },
  channelName: {
    flex: 1,
    color: theme.colors.subtle,
    fontFamily: theme.fonts.medium,
    fontSize: 16,
  },
  bright: { color: theme.colors.text, fontFamily: theme.fonts.semibold },
  pip: {
    position: "absolute",
    left: -4,
    top: 16,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: theme.colors.text,
  },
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
  member: {
    height: 34,
    paddingLeft: 44,
    paddingRight: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  memberName: {
    flex: 1,
    color: theme.colors.muted,
    fontFamily: theme.fonts.medium,
    fontSize: 14,
  },
}));
