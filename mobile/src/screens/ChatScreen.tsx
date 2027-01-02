import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import {
  ArrowLeft,
  ChevronRight,
  FileText,
  Hash,
  Phone,
  Plus,
  Search,
  SendHorizontal,
  Smile,
  UsersRound,
} from "lucide-react-native";
import { useState } from "react";
import { FlatList, KeyboardAvoidingView, Pressable, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { StyleSheet } from "react-native-unistyles";

import { Avatar, GroupAvatar } from "../components/Avatar";
import { ConnectionBanner } from "../components/ConnectionBanner";
import { IconButton } from "../components/IconButton";
import type { RootParams } from "../navigation/types";
import {
  channelMessages,
  conversations,
  dmMessages,
  type Message,
  personById,
  servers,
} from "../sample/data";
import { soon } from "../sample/soon";
import { useShell } from "../sample/store";
import { CallRow } from "../shell/UserCard";
import { colors } from "../theme";

type Params = RootParams["Chat"];

const STATUS = { online: "Online", idle: "Idle", offline: "Offline" };

const groupMembers = (id: string) =>
  (conversations.find((c) => c.id === id)?.memberIds ?? []).map(personById);

function describe({ kind, id }: Params) {
  if (kind === "channel") {
    const server = servers.find((s) => s.channels.some((c) => c.id === id));
    const name = server?.channels.find((c) => c.id === id)?.name ?? "";
    return { name, detail: server?.name ?? "", online: false, hint: `#${name}` };
  }
  if (kind === "group") {
    const online = groupMembers(id).filter((p) => p.presence !== "offline").length;
    const name = conversations.find((c) => c.id === id)?.name ?? "";
    return { name, detail: `${online + 1} Online`, online: true, hint: name };
  }
  const { name, presence } = personById(id);
  return { name, detail: STATUS[presence], online: presence === "online", hint: `@${name}` };
}

function Divider({ label, fresh = false }: { label: string; fresh?: boolean }) {
  return (
    <View style={styles.divider}>
      <View style={[styles.rule, fresh && styles.ruleFresh]} />
      <Text style={[styles.dividerText, fresh && styles.dividerFresh]}>{label}</Text>
      <View style={[styles.rule, fresh && styles.ruleFresh]} />
    </View>
  );
}

function MessageRow({ message, previous }: { message: Message; previous: Message | undefined }) {
  const author = personById(message.authorId);
  const follows =
    previous?.authorId === message.authorId && message.isNew !== true && !message.replyTo;
  return (
    <View>
      {previous === undefined && <Divider label="Today" />}
      {message.isNew === true && <Divider label="New messages" fresh />}
      {message.replyTo && (
        <View style={styles.reply}>
          <View style={styles.elbow} />
          <Avatar
            id={message.replyTo.authorId}
            name={personById(message.replyTo.authorId).name}
            size={16}
          />
          <Text style={styles.replyText} numberOfLines={1}>
            <Text style={styles.replyName}>{personById(message.replyTo.authorId).name}</Text>
            {`  ${message.replyTo.text}`}
          </Text>
        </View>
      )}
      <View
        style={[
          styles.message,
          follows && styles.follows,
          message.replyTo !== undefined && styles.replied,
        ]}
      >
        <View style={styles.gutter}>
          {!follows && <Avatar id={author.id} name={author.name} size={40} />}
        </View>
        <View style={styles.body}>
          {!follows && (
            <View style={styles.byline}>
              <Text style={styles.author}>{author.name}</Text>
              <Text style={styles.time}>{message.time}</Text>
            </View>
          )}
          <Text style={styles.messageText}>{message.text}</Text>
          {message.file && (
            <Pressable
              accessibilityRole="button"
              android_ripple={{ color: colors.surface4 }}
              style={styles.file}
              onPress={() => soon("Files")}
            >
              <FileText size={30} color={colors.muted} />
              <View style={styles.body}>
                <Text style={styles.fileName} numberOfLines={1}>
                  {message.file.name}
                </Text>
                <Text style={styles.time}>{message.file.size}</Text>
              </View>
            </Pressable>
          )}
        </View>
      </View>
    </View>
  );
}

function Composer({ hint }: { hint: string }) {
  const [text, setText] = useState("");
  const offline = useShell((s) => s.offline);
  const hasText = text.trim() !== "";
  return (
    <View style={styles.composer}>
      <IconButton
        icon={Plus}
        color={colors.muted}
        label="Attach a file"
        disabled={offline}
        onPress={() => soon("Attachments")}
      />
      <TextInput
        style={styles.input}
        value={text}
        onChangeText={setText}
        placeholder={`Message ${hint}`}
        placeholderTextColor={colors.subtle}
        cursorColor={colors.brandText}
        multiline
      />
      <IconButton icon={Smile} color={colors.muted} label="Emoji" onPress={() => soon("Emoji")} />
      {hasText && (
        <IconButton
          icon={SendHorizontal}
          label="Send"
          disabled={offline}
          color={colors.brandText}
          onPress={() => soon("Sending messages")}
        />
      )}
    </View>
  );
}

export function ChatScreen({ route, navigation }: NativeStackScreenProps<RootParams, "Chat">) {
  const { kind, id } = route.params;
  const { top, bottom } = useSafeAreaInsets();
  const { offline, inCall } = useShell();
  const { name, detail, online, hint } = describe(route.params);
  const authorId = kind === "group" ? "jules" : id;
  const messages = (kind === "channel" ? channelMessages : dmMessages(authorId)).toReversed();

  return (
    <KeyboardAvoidingView
      behavior="padding"
      keyboardVerticalOffset={-bottom}
      style={[styles.root, { paddingTop: top }]}
    >
      <View style={styles.header}>
        <IconButton icon={ArrowLeft} label="Back" onPress={() => navigation.goBack()} />
        {kind === "channel" && <Hash size={22} color={colors.muted} />}
        {kind === "group" && <GroupAvatar members={groupMembers(id)} size={34} />}
        {kind === "dm" && (
          <Avatar id={id} name={name} size={34} presence={personById(id).presence} />
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${name}, ${detail}, details`}
          style={styles.heading}
          onPress={() => soon("Chat details")}
        >
          <View style={styles.nameLine}>
            <Text style={styles.name} numberOfLines={1}>
              {name}
            </Text>
            <ChevronRight size={16} strokeWidth={2.5} color={colors.muted} />
          </View>
          <View style={styles.nameLine}>
            {online && <View style={styles.online} />}
            <Text style={styles.time} numberOfLines={1}>
              {detail}
            </Text>
          </View>
        </Pressable>
        {kind === "channel" ? (
          <IconButton icon={UsersRound} label="Members" onPress={() => soon("Members")} />
        ) : (
          <IconButton
            icon={Phone}
            label="Start call"
            disabled={offline}
            onPress={() => soon("Calls")}
          />
        )}
        <IconButton icon={Search} label="Search" onPress={() => soon("Search")} />
      </View>
      <ConnectionBanner />
      <FlatList
        inverted
        data={messages}
        keyExtractor={(m) => m.id}
        renderItem={({ item, index }) => (
          <MessageRow message={item} previous={messages[index + 1]} />
        )}
        contentContainerStyle={styles.thread}
        keyboardShouldPersistTaps="handled"
      />
      {inCall && <CallRow />}
      <Composer hint={hint} />
      <View style={{ height: bottom + 8 }} />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create((theme) => ({
  root: { flex: 1, backgroundColor: theme.colors.background },
  header: {
    minHeight: 64,
    paddingHorizontal: 4,
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.line,
  },
  heading: { flex: 1, minHeight: 48, marginLeft: 12, justifyContent: "center" },
  nameLine: { flexDirection: "row", alignItems: "center", gap: 5 },
  online: { width: 8, height: 8, borderRadius: 4, backgroundColor: theme.colors.success },
  name: { flexShrink: 1, color: theme.colors.text, fontFamily: theme.fonts.semibold, fontSize: 17 },
  time: { color: theme.colors.muted, fontFamily: theme.fonts.regular, fontSize: 12 },
  thread: { paddingHorizontal: 16, paddingBottom: 8, paddingTop: 12 },
  divider: { marginTop: 20, flexDirection: "row", alignItems: "center", gap: 12 },
  rule: { flex: 1, height: 1, backgroundColor: theme.colors.line },
  ruleFresh: { backgroundColor: theme.colors.pink, opacity: 0.55 },
  dividerText: { color: theme.colors.muted, fontFamily: theme.fonts.semibold, fontSize: 13 },
  dividerFresh: { color: theme.colors.pink },
  message: { marginTop: 18, flexDirection: "row", gap: 14 },
  follows: { marginTop: 4 },
  replied: { marginTop: 4 },
  gutter: { width: 40 },
  reply: {
    marginTop: 18,
    paddingLeft: 54,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  elbow: {
    position: "absolute",
    left: 20,
    top: 9,
    width: 30,
    height: 12,
    borderLeftWidth: 2,
    borderTopWidth: 2,
    borderTopLeftRadius: 7,
    borderColor: theme.colors.lineStrong,
  },
  replyText: {
    flex: 1,
    color: theme.colors.muted,
    fontFamily: theme.fonts.regular,
    fontSize: 13,
  },
  replyName: { color: theme.colors.text, fontFamily: theme.fonts.semibold },
  file: {
    marginTop: 6,
    minHeight: 58,
    paddingHorizontal: 12,
    borderRadius: 12,
    overflow: "hidden",
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface1,
  },
  fileName: { color: theme.colors.brandText, fontFamily: theme.fonts.medium, fontSize: 15 },
  body: { flex: 1 },
  byline: { marginBottom: 2, flexDirection: "row", alignItems: "baseline", gap: 9 },
  author: { color: theme.colors.text, fontFamily: theme.fonts.semibold, fontSize: 16 },
  messageText: {
    color: theme.colors.text,
    fontFamily: theme.fonts.regular,
    fontSize: 16,
    lineHeight: 23,
  },
  composer: {
    marginTop: 6,
    marginHorizontal: 12,
    minHeight: 52,
    paddingHorizontal: 4,
    paddingVertical: 2,
    borderRadius: 20,
    flexDirection: "row",
    alignItems: "flex-end",
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface2,
  },
  input: {
    flex: 1,
    maxHeight: 132,
    paddingVertical: 12,
    color: theme.colors.text,
    fontFamily: theme.fonts.regular,
    fontSize: 16,
  },
}));
