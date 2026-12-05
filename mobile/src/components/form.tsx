import { type ComponentRef, type ReactNode, type Ref, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  Text,
  TextInput,
  type TextInputProps,
  View,
} from "react-native";
import { StyleSheet, useUnistyles } from "react-native-unistyles";

export function Field({
  label,
  error,
  hint,
  children,
}: {
  label: string;
  error?: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      {children}
      {error ? (
        <Text style={styles.error} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : (
        hint && <Text style={styles.hint}>{hint}</Text>
      )}
    </View>
  );
}

type InputProps = TextInputProps & {
  invalid?: boolean;
  prefix?: string;
  ref?: Ref<ComponentRef<typeof TextInput>>;
};

export function Input({ invalid, prefix, style, ref, ...props }: InputProps) {
  const { theme } = useUnistyles();
  return (
    <View style={[styles.inputBox, invalid && styles.inputInvalid]}>
      {prefix && <Text style={styles.prefix}>{prefix}</Text>}
      <TextInput
        ref={ref}
        placeholderTextColor={theme.colors.muted}
        selectionColor={theme.colors.brand}
        style={[styles.input, style]}
        {...props}
      />
    </View>
  );
}

export function PasswordInput(props: InputProps) {
  const [shown, setShown] = useState(false);
  return (
    <View>
      <Input secureTextEntry={!shown} style={styles.passwordInput} {...props} />
      <Pressable
        onPress={() => setShown((s) => !s)}
        style={styles.toggle}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={shown ? "Hide password" : "Show password"}
      >
        <Text style={styles.toggleText}>{shown ? "Hide" : "Show"}</Text>
      </Pressable>
    </View>
  );
}

export function SubmitButton({
  pending,
  onPress,
  children,
}: {
  pending: boolean;
  onPress: () => void;
  children: string;
}) {
  const { theme } = useUnistyles();
  return (
    <Pressable
      onPress={onPress}
      disabled={pending}
      accessibilityRole="button"
      accessibilityLabel={children}
      accessibilityState={pending ? { busy: true, disabled: true } : undefined}
      style={({ pressed }) => [styles.button, (pressed || pending) && styles.buttonDimmed]}
    >
      {pending && <ActivityIndicator color={theme.colors.foreground} size="small" />}
      <Text style={styles.buttonText}>{children}</Text>
    </Pressable>
  );
}

export function TextButton({ onPress, children }: { onPress: () => void; children: string }) {
  return (
    <Pressable onPress={onPress} hitSlop={8} accessibilityRole="button">
      <Text style={styles.textButton}>{children}</Text>
    </Pressable>
  );
}

export function ErrorBanner({ message }: { message: string }) {
  return (
    <View style={styles.banner} accessibilityRole="alert" accessibilityLiveRegion="assertive">
      <Text style={styles.bannerText}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  field: { gap: theme.space(2) },
  label: { color: theme.colors.foreground, fontSize: 14, fontWeight: "500" },
  hint: { color: theme.colors.muted, fontSize: 12 },
  error: { color: theme.colors.destructive, fontSize: 12 },
  inputBox: {
    flexDirection: "row",
    alignItems: "center",
    height: 48,
    borderRadius: theme.radius,
    borderWidth: 1,
    borderColor: theme.colors.input,
    backgroundColor: theme.colors.card,
    paddingHorizontal: theme.space(3),
  },
  inputInvalid: { borderColor: theme.colors.destructive },
  prefix: { color: theme.colors.muted, fontSize: 16, marginRight: theme.space(1) },
  input: { flex: 1, color: theme.colors.foreground, fontSize: 16, paddingVertical: 0 },
  passwordInput: { paddingRight: theme.space(12) },
  toggle: {
    position: "absolute",
    right: theme.space(3),
    top: 0,
    bottom: 0,
    justifyContent: "center",
  },
  toggleText: { color: theme.colors.brandText, fontSize: 13, fontWeight: "600" },
  button: {
    height: 48,
    borderRadius: theme.radius,
    backgroundColor: theme.colors.brand,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: theme.space(2),
  },
  buttonDimmed: { opacity: 0.7 },
  buttonText: { color: theme.colors.foreground, fontSize: 16, fontWeight: "600" },
  banner: {
    borderRadius: theme.radius,
    borderWidth: 1,
    borderColor: `${theme.colors.destructive}4d`,
    backgroundColor: `${theme.colors.destructive}1a`,
    padding: theme.space(3),
  },
  textButton: { color: theme.colors.brandText, fontSize: 14, fontWeight: "600" },
  bannerText: { color: theme.colors.destructive, fontSize: 14 },
}));
