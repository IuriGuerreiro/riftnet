import { Text, View } from "react-native";
import { SvgXml } from "react-native-svg";
import { StyleSheet } from "react-native-unistyles";

import { ART } from "../sample/art";
import type { Person, Presence } from "../sample/data";
import { colors } from "../theme";
import { personTone, toneFor } from "../tone";

export function Avatar({
  id,
  name,
  size = 32,
  presence,
  square = false,
  ring,
  edge = colors.background,
}: {
  id: string;
  name: string;
  size?: number;
  presence?: Presence;
  square?: boolean;
  ring?: string;
  edge?: string;
}) {
  const art = ART[id];
  const tone = square ? toneFor(id) : personTone(id);
  const dot = Math.max(10, Math.round(size * 0.29));
  return (
    <View style={{ width: size, height: size }}>
      <View
        style={[
          styles.face,
          {
            width: size,
            height: size,
            borderRadius: square ? 14 : size / 2,
            backgroundColor: tone.bg,
          },
          ring !== undefined && { borderWidth: 2, borderColor: ring },
        ]}
      >
        {art !== undefined ? (
          <SvgXml xml={art} width={size} height={size} />
        ) : (
          <Text
            allowFontScaling={false}
            style={[styles.initial, { color: tone.fg, fontSize: size * 0.42 }]}
          >
            {name.charAt(0).toUpperCase()}
          </Text>
        )}
      </View>
      {presence !== undefined && (
        <View
          style={[
            styles.badge,
            {
              width: dot + 5,
              height: dot + 5,
              borderRadius: dot,
              backgroundColor: edge,
            },
          ]}
        >
          <View
            style={[
              { width: dot, height: dot, borderRadius: dot / 2 },
              presence === "online" && { backgroundColor: colors.success },
              presence === "idle" && { backgroundColor: colors.warning },
              presence === "offline" && { borderWidth: 2.5, borderColor: colors.subtle },
            ]}
          >
            {presence === "idle" && (
              <View
                style={{
                  width: dot * 0.72,
                  height: dot * 0.72,
                  borderRadius: dot,
                  backgroundColor: edge,
                }}
              />
            )}
          </View>
        </View>
      )}
    </View>
  );
}

export function GroupAvatar({
  members,
  size = 32,
  edge = colors.background,
}: {
  members: Person[];
  size?: number;
  edge?: string;
}) {
  const [back, front] = members;
  const inner = Math.round(size * 0.68);
  return (
    <View style={{ width: size, height: size }}>
      {back && <Avatar id={back.id} name={back.name} size={inner} />}
      {front && (
        <View style={[styles.front, { borderColor: edge }]}>
          <Avatar id={front.id} name={front.name} size={inner} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  face: { alignItems: "center", justifyContent: "center", overflow: "hidden" },
  initial: { fontFamily: theme.fonts.displayMedium, includeFontPadding: false },
  badge: {
    position: "absolute",
    right: -4,
    bottom: -4,
    alignItems: "center",
    justifyContent: "center",
  },
  front: { position: "absolute", right: -2, bottom: -2, borderWidth: 2, borderRadius: 999 },
}));
