import { MessageCircle, Plus, Volume2 } from "lucide-react-native";
import type { ReactNode } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";

import { Avatar } from "../components/Avatar";
import { conversations, servers } from "../sample/data";
import { soon } from "../sample/soon";
import { useShell } from "../sample/store";
import { colors } from "../theme";

function Tile({
  label,
  selected = false,
  unread = false,
  fill,
  onPress,
  children,
}: {
  label: string;
  selected?: boolean;
  unread?: boolean;
  fill?: string;
  onPress: () => void;
  children: ReactNode;
}) {
  return (
    <View style={styles.slot}>
      {(selected || unread) && <View style={[styles.pip, selected && styles.pipSelected]} />}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={unread ? `${label}, unread` : label}
        accessibilityState={{ selected }}
        android_ripple={{ color: "#ffffff24", foreground: true }}
        style={[styles.tile, fill !== undefined && { backgroundColor: fill }]}
        onPress={onPress}
      >
        {children}
      </Pressable>
    </View>
  );
}

export function ServerRail({ bottomSpace }: { bottomSpace: number }) {
  const { serverId, inCall, noServers, set } = useShell();
  const home = serverId === null;
  return (
    <ScrollView
      style={styles.rail}
      contentContainerStyle={{ paddingBottom: bottomSpace, paddingTop: 6 }}
      showsVerticalScrollIndicator={false}
    >
      <Tile
        label="Direct messages"
        selected={home}
        unread={conversations.some((c) => c.unread > 0)}
        fill={home ? colors.brand : colors.surface2}
        onPress={() => set({ serverId: null })}
      >
        <MessageCircle
          size={24}
          color={home ? colors.onBrand : colors.muted}
          fill={home ? colors.onBrand : colors.muted}
        />
      </Tile>
      <View style={styles.rule} />
      {!noServers &&
        servers.map((server) => (
          <Tile
            key={server.id}
            label={server.name}
            selected={server.id === serverId}
            unread={server.unread !== undefined}
            onPress={() => set({ serverId: server.id })}
          >
            <Avatar id={server.id} name={server.name} size={48} square />
            {inCall && server.id === "northline" && (
              <View style={styles.voice}>
                <Volume2 size={12} color={colors.text} />
              </View>
            )}
          </Tile>
        ))}
      <Tile label="Add a server" fill={colors.surface2} onPress={() => soon("Add a server")}>
        <View style={styles.add}>
          <Plus size={16} strokeWidth={3} color={colors.surface2} />
        </View>
      </Tile>
    </ScrollView>
  );
}

const styles = StyleSheet.create((theme) => ({
  rail: { width: 72, flexGrow: 0 },
  slot: { height: 58, alignItems: "center", justifyContent: "center" },
  pip: {
    position: "absolute",
    left: -4,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: theme.colors.text,
  },
  pipSelected: { height: 40 },
  tile: {
    width: 48,
    height: 48,
    borderRadius: 14,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  rule: {
    height: 1,
    width: 48,
    marginVertical: 6,
    alignSelf: "center",
    backgroundColor: theme.colors.line,
  },
  voice: {
    position: "absolute",
    top: 0,
    right: 0,
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.colors.ink,
  },
  add: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.colors.muted,
  },
}));
