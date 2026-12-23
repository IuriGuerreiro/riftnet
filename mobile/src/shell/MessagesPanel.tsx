import { useNavigation } from "@react-navigation/native";
import { Gamepad2, Mail, MonitorUp, Plus, Search, UserPlus, Volume2 } from "lucide-react-native";
import { FlatList, Pressable, ScrollView, Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";

import { Avatar, GroupAvatar } from "../components/Avatar";
import { Chip } from "../components/Chip";
import { type Conversation, conversations, friends, personById, received } from "../sample/data";
import { soon } from "../sample/soon";
import { colors } from "../theme";

const ACTIVITY = { game: Gamepad2, screen: MonitorUp, voice: Volume2 };

function ActivityCards() {
  const navigation = useNavigation();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.cards}
    >
      {friends.map((f) => {
        if (!f.activity) return null;
        const Icon = ACTIVITY[f.activity.kind];
        return (
          <Pressable
            key={f.id}
            accessibilityRole="button"
            android_ripple={{ color: colors.surface4 }}
            style={styles.card}
            onPress={() => navigation.navigate("Chat", { kind: "dm", id: f.id })}
          >
            <View style={styles.cardIcon}>
              <Icon size={26} color={colors.brandText} />
            </View>
            <View style={styles.cardText}>
              <Avatar id={f.id} name={f.name} size={24} />
              <Text style={styles.cardName} numberOfLines={1}>
                {f.name}
              </Text>
              <Text style={styles.cardDetail} numberOfLines={1}>
                {f.activity.title}
              </Text>
            </View>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

function Header() {
  const navigation = useNavigation();
  return (
    <View>
      <Text style={styles.title} accessibilityRole="header">
        Messages
      </Text>
      <View style={styles.actions}>
        <Chip icon={Search} label="Search" onPress={() => soon("Search")} />
        <Chip
          icon={Mail}
          label="Friend requests"
          count={received.length}
          onPress={() => navigation.navigate("Friends", { tab: "requests" })}
        />
        <Chip
          icon={UserPlus}
          label="Friends"
          text="Friends"
          style={styles.grow}
          onPress={() => navigation.navigate("Friends", { tab: "friends" })}
        />
        <Chip icon={Plus} label="New message" brand onPress={() => soon("New message")} />
      </View>
      <ActivityCards />
    </View>
  );
}

function Row({ item }: { item: Conversation }) {
  const navigation = useNavigation();
  const unread = item.unread > 0;
  return (
    <Pressable
      accessibilityRole="button"
      android_ripple={{ color: colors.surface3 }}
      style={styles.row}
      onPress={() =>
        navigation.navigate("Chat", { kind: item.group ? "group" : "dm", id: item.id })
      }
    >
      {item.group ? (
        <GroupAvatar members={item.memberIds.map(personById)} size={36} />
      ) : (
        <Avatar id={item.id} name={item.name} size={36} presence={personById(item.id).presence} />
      )}
      <View style={styles.rowText}>
        <View style={styles.line}>
          <Text style={[styles.name, unread && styles.nameUnread]} numberOfLines={1}>
            {item.name}
          </Text>
          <Text style={[styles.time, unread && styles.previewUnread]}>{item.time}</Text>
        </View>
        <View style={styles.line}>
          <Text style={[styles.preview, unread && styles.previewUnread]} numberOfLines={1}>
            {item.preview}
          </Text>
          {unread && (
            <View style={styles.badge}>
              <Text style={styles.count}>{item.unread}</Text>
            </View>
          )}
        </View>
      </View>
    </Pressable>
  );
}

export function MessagesPanel({ bottomSpace }: { bottomSpace: number }) {
  return (
    <FlatList
      data={conversations}
      keyExtractor={(c) => c.id}
      ListHeaderComponent={Header}
      renderItem={({ item }) => <Row item={item} />}
      contentContainerStyle={{ paddingBottom: bottomSpace }}
      showsVerticalScrollIndicator={false}
    />
  );
}

const styles = StyleSheet.create((theme) => ({
  grow: { flex: 1 },
  title: {
    paddingTop: 16,
    paddingHorizontal: 16,
    color: theme.colors.text,
    fontFamily: theme.fonts.display,
    fontSize: 20,
  },
  actions: { paddingHorizontal: 16, paddingTop: 12, flexDirection: "row", gap: 10 },
  cards: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 12, gap: 8 },
  card: {
    width: 184,
    height: 84,
    padding: 8,
    borderRadius: 16,
    overflow: "hidden",
    flexDirection: "row",
    gap: 10,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface1,
  },
  cardIcon: {
    width: 58,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.colors.surface3,
  },
  cardText: { flex: 1, justifyContent: "center" },
  cardName: {
    marginTop: 3,
    color: theme.colors.text,
    fontFamily: theme.fonts.semibold,
    fontSize: 14,
    lineHeight: 18,
  },
  cardDetail: {
    color: theme.colors.muted,
    fontFamily: theme.fonts.regular,
    fontSize: 12,
    lineHeight: 16,
  },
  row: {
    minHeight: 54,
    marginHorizontal: 8,
    paddingHorizontal: 8,
    borderRadius: 12,
    overflow: "hidden",
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  rowText: { flex: 1 },
  line: { flexDirection: "row", alignItems: "center", gap: 8 },
  name: {
    flex: 1,
    color: theme.colors.muted,
    fontFamily: theme.fonts.medium,
    fontSize: 16,
    lineHeight: 21,
  },
  nameUnread: { color: theme.colors.text, fontFamily: theme.fonts.semibold },
  time: { color: theme.colors.subtle, fontFamily: theme.fonts.regular, fontSize: 12 },
  preview: {
    flex: 1,
    color: theme.colors.subtle,
    fontFamily: theme.fonts.regular,
    fontSize: 14,
    lineHeight: 18,
  },
  previewUnread: { color: theme.colors.text },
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
