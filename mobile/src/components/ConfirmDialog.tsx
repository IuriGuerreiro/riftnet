import { Modal, Pressable, Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";

import { Button } from "./Button";

export function ConfirmDialog({
  visible,
  title,
  text,
  confirm,
  pending,
  onConfirm,
  onCancel,
}: {
  visible: boolean;
  title: string;
  text: string;
  confirm: string;
  pending: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onCancel}
    >
      <View style={styles.root}>
        <Pressable
          style={styles.backdrop}
          onPress={onCancel}
          importantForAccessibility="no"
          accessible={false}
        />
        <View style={styles.card}>
          <Text style={styles.title} accessibilityRole="header">
            {title}
          </Text>
          <Text style={styles.text}>{text}</Text>
          <Button label={confirm} variant="danger" pending={pending} onPress={onConfirm} />
          <Button label="Cancel" variant="secondary" onPress={onCancel} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create((theme) => ({
  root: { flex: 1, justifyContent: "center", padding: 24 },
  backdrop: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "#000000a6",
  },
  card: {
    padding: 20,
    gap: 12,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: theme.colors.lineStrong,
    backgroundColor: theme.colors.surface2,
  },
  title: { color: theme.colors.text, fontFamily: theme.fonts.display, fontSize: 20 },
  text: {
    marginBottom: 6,
    color: theme.colors.muted,
    fontFamily: theme.fonts.regular,
    fontSize: 16,
    lineHeight: 22,
  },
}));
