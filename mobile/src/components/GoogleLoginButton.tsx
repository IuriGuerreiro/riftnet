import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";

import { useGoogleLogin, useHasGoogleLogin } from "../api/google";
import { Button } from "./Button";
import { FormError } from "./form";
import { GoogleIcon } from "./GoogleIcon";

export function GoogleLoginButton() {
  const available = useHasGoogleLogin();
  const login = useGoogleLogin();
  if (!available) return null;
  return (
    <View style={styles.root}>
      <View style={styles.divider}>
        <View style={styles.line} />
        <Text style={styles.or}>or</Text>
        <View style={styles.line} />
      </View>
      <FormError error={login.error} />
      <Button
        label="Continue with Google"
        icon={GoogleIcon}
        variant="secondary"
        pending={login.isPending}
        onPress={() => login.mutate()}
      />
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  root: { gap: 12 },
  divider: { flexDirection: "row", alignItems: "center", gap: 12 },
  line: { flex: 1, height: 1, backgroundColor: theme.colors.line },
  or: { color: theme.colors.muted, fontFamily: theme.fonts.regular, fontSize: 14 },
}));
