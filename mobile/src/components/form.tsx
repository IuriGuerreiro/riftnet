import { PASSWORD_RULES } from "@riftnet/client-shared/schemas/auth";
import { Check, CircleAlert, Eye, EyeOff } from "lucide-react-native";
import { type ComponentRef, type Ref, useState } from "react";
import { type Control, type FieldPath, type FieldValues, useController } from "react-hook-form";
import { Text, TextInput, type TextInputProps, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";

import { errorText } from "../api/errors";
import { colors } from "../theme";
import { IconButton } from "./IconButton";

export type InputRef = ComponentRef<typeof TextInput>;

interface FieldProps<T extends FieldValues> extends Omit<
  TextInputProps,
  "value" | "onChangeText" | "onBlur" | "style"
> {
  control: Control<T>;
  name: FieldPath<T>;
  label: string;
  hint?: string;
  prefix?: string;
  password?: boolean;
  normalize?: (text: string) => string;
  ref?: Ref<InputRef>;
}

export function TextField<T extends FieldValues>({
  control,
  name,
  label,
  hint,
  prefix,
  password = false,
  normalize = (text) => text,
  ref,
  ...input
}: FieldProps<T>) {
  const { field, fieldState } = useController({ control, name });
  const [focused, setFocused] = useState(false);
  const [shown, setShown] = useState(false);
  const error = fieldState.error?.message;
  const note = error ?? hint;
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View style={[styles.box, focused && styles.focused, error !== undefined && styles.invalid]}>
        {prefix !== undefined && <Text style={styles.prefix}>{prefix}</Text>}
        <TextInput
          ref={ref}
          accessibilityLabel={label}
          accessibilityHint={note}
          autoCapitalize="none"
          autoCorrect={false}
          placeholderTextColor={colors.subtle}
          selectionColor={colors.brand}
          secureTextEntry={password && !shown}
          {...input}
          style={styles.input}
          value={field.value}
          onChangeText={(text) => field.onChange(normalize(text))}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            field.onBlur();
          }}
        />
        {password && (
          <IconButton
            icon={shown ? EyeOff : Eye}
            label={shown ? "Hide password" : "Show password"}
            color={colors.muted}
            onPress={() => setShown((s) => !s)}
          />
        )}
      </View>
      {note !== undefined && (
        <Text
          style={[styles.note, error !== undefined && styles.noteError]}
          accessibilityLiveRegion="polite"
        >
          {note}
        </Text>
      )}
    </View>
  );
}

export function EmailField<T extends FieldValues>(props: Omit<FieldProps<T>, "label">) {
  return (
    <TextField
      label="Email"
      placeholder="you@example.com"
      keyboardType="email-address"
      autoComplete="email"
      normalize={(text) => text.trim()}
      {...props}
    />
  );
}

export function PasswordRules({ password }: { password: string }) {
  return (
    <View style={styles.rules}>
      {PASSWORD_RULES.map((rule) => {
        const met = rule.test(password);
        return (
          <View
            key={rule.label}
            accessible
            accessibilityLabel={`${rule.label}, ${met ? "met" : "not met"}`}
            style={[styles.rule, met && styles.ruleMet]}
          >
            {met && <Check size={14} color={colors.success} />}
            <Text style={[styles.ruleText, met && styles.ruleTextMet]}>{rule.label}</Text>
          </View>
        );
      })}
    </View>
  );
}

export function FormError({ error }: { error: unknown }) {
  if (error === null || error === undefined) return null;
  return (
    <View style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="assertive">
      <CircleAlert size={20} color={colors.danger} />
      <Text style={styles.errorText}>{errorText(error)}</Text>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  field: { gap: 8 },
  label: { color: theme.colors.muted, fontFamily: theme.fonts.semibold, fontSize: 14 },
  box: {
    minHeight: 52,
    paddingLeft: 16,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: theme.colors.surface2,
    backgroundColor: theme.colors.surface2,
    flexDirection: "row",
    alignItems: "center",
  },
  focused: { borderColor: theme.colors.brand },
  invalid: { borderColor: theme.colors.danger },
  prefix: { color: theme.colors.muted, fontFamily: theme.fonts.regular, fontSize: 16 },
  input: {
    flex: 1,
    minHeight: 49,
    paddingVertical: 0,
    paddingLeft: 0,
    paddingRight: 16,
    color: theme.colors.text,
    fontFamily: theme.fonts.regular,
    fontSize: 16,
  },
  note: { color: theme.colors.muted, fontFamily: theme.fonts.regular, fontSize: 13 },
  noteError: { color: theme.colors.danger },
  rules: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  rule: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: theme.colors.lineStrong,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  ruleMet: {
    borderColor: `${theme.colors.success}4d`,
    backgroundColor: `${theme.colors.success}1a`,
  },
  ruleText: { color: theme.colors.muted, fontFamily: theme.fonts.medium, fontSize: 13 },
  ruleTextMet: { color: theme.colors.success },
  error: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: `${theme.colors.danger}1f`,
    flexDirection: "row",
    gap: 10,
  },
  errorText: {
    flex: 1,
    color: theme.colors.text,
    fontFamily: theme.fonts.medium,
    fontSize: 15,
    lineHeight: 20,
  },
}));
