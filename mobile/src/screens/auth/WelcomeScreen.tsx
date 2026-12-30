import { useNavigation } from "@react-navigation/native";
import { Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { StyleSheet } from "react-native-unistyles";

import { Button } from "../../components/Button";
import { GoogleLoginButton } from "../../components/GoogleLoginButton";
import { RiftnetMark } from "../../components/RiftnetMark";

export function WelcomeScreen() {
  const navigation = useNavigation();
  const { top, bottom } = useSafeAreaInsets();
  return (
    <View style={[styles.root, { paddingTop: top, paddingBottom: bottom + 20 }]}>
      <View style={styles.brand}>
        <RiftnetMark size={112} />
        <Text style={styles.title} accessibilityRole="header">
          Welcome to Riftnet
        </Text>
        <Text style={styles.text}>Your friends, servers and calls, on your phone.</Text>
      </View>
      <Button label="Create an account" onPress={() => navigation.navigate("Register")} />
      <Button label="Log in" variant="secondary" onPress={() => navigation.navigate("Login")} />
      <GoogleLoginButton />
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  root: { flex: 1, paddingHorizontal: 20, gap: 12, backgroundColor: theme.colors.background },
  brand: { flex: 1, alignItems: "center", justifyContent: "center", gap: 10 },
  title: { marginTop: 14, color: theme.colors.text, fontFamily: theme.fonts.display, fontSize: 28 },
  text: {
    color: theme.colors.muted,
    fontFamily: theme.fonts.regular,
    fontSize: 16,
    lineHeight: 22,
    textAlign: "center",
  },
}));
