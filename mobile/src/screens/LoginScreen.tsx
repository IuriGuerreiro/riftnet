import {
  type Credentials,
  loginSchema,
  PASSWORD_RULES,
  registerSchema,
} from "@adept/client-core/schemas/auth";
import { zodResolver } from "@hookform/resolvers/zod";
import { type ComponentRef, useRef, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { Text, type TextInput, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";

import { useLogin, useRegister } from "../api/auth";
import { errorText } from "../api/errors";
import { AuthShell } from "../components/AuthShell";
import {
  ErrorBanner,
  Field,
  Input,
  PasswordInput,
  SubmitButton,
  TextButton,
} from "../components/form";

export function LoginScreen() {
  const [mode, setMode] = useState<"login" | "register">("login");
  const login = useLogin();
  const register = useRegister();
  const action = mode === "login" ? login : register;
  const passwordRef = useRef<ComponentRef<typeof TextInput>>(null);

  const form = useForm<Credentials>({
    resolver: zodResolver(mode === "login" ? loginSchema : registerSchema),
    defaultValues: { email: "", password: "" },
  });
  const { errors } = form.formState;
  const password = useWatch({ control: form.control, name: "password" });
  const onSubmit = form.handleSubmit((values) => {
    if (action.isPending) return;
    action.mutate(values);
  });
  const switchMode = () => {
    login.reset();
    register.reset();
    form.clearErrors();
    setMode(mode === "login" ? "register" : "login");
  };

  return (
    <AuthShell
      title={mode === "login" ? "Welcome back" : "Create your account"}
      subtitle={
        mode === "login"
          ? "Log in to your Riftnet account."
          : "It takes a minute. You'll pick a username next."
      }
      footer={
        <View style={styles.footer}>
          <Text style={styles.footerText}>
            {mode === "login" ? "New to Riftnet?" : "Already have an account?"}
          </Text>
          <TextButton onPress={switchMode}>
            {mode === "login" ? "Create an account" : "Log in"}
          </TextButton>
        </View>
      }
    >
      {action.error && <ErrorBanner message={errorText(action.error)} />}
      <Field label="Email" error={errors.email?.message}>
        <Controller
          control={form.control}
          name="email"
          render={({ field }) => (
            <Input
              value={field.value}
              onChangeText={field.onChange}
              onBlur={field.onBlur}
              invalid={!!errors.email}
              placeholder="you@example.com"
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
              textContentType="emailAddress"
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => passwordRef.current?.focus()}
              accessibilityLabel="Email"
            />
          )}
        />
      </Field>
      <Field label="Password" error={errors.password?.message}>
        <Controller
          control={form.control}
          name="password"
          render={({ field }) => (
            <PasswordInput
              ref={passwordRef}
              value={field.value}
              onChangeText={field.onChange}
              onBlur={field.onBlur}
              invalid={!!errors.password}
              autoCapitalize="none"
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              textContentType={mode === "login" ? "password" : "newPassword"}
              returnKeyType="go"
              onSubmitEditing={() => void onSubmit()}
              accessibilityLabel="Password"
            />
          )}
        />
        {mode === "register" && (
          <View style={styles.rules} accessibilityLabel="Password rules">
            {PASSWORD_RULES.map((r) => {
              const ok = r.test(password);
              return (
                <View key={r.label} style={[styles.rule, ok && styles.ruleOk]}>
                  <Text style={[styles.ruleText, ok && styles.ruleTextOk]}>
                    {ok ? "✓ " : "· "}
                    {r.label}
                  </Text>
                </View>
              );
            })}
          </View>
        )}
      </Field>
      <SubmitButton pending={action.isPending} onPress={() => void onSubmit()}>
        {mode === "login"
          ? action.isPending
            ? "Logging in"
            : "Log in"
          : action.isPending
            ? "Creating account"
            : "Create account"}
      </SubmitButton>
    </AuthShell>
  );
}

const styles = StyleSheet.create((theme) => ({
  footer: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: theme.space(1) },
  footerText: { color: theme.colors.muted, fontSize: 14 },
  rules: { flexDirection: "row", flexWrap: "wrap", gap: theme.space(1.5) },
  rule: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: theme.colors.border,
    paddingHorizontal: theme.space(2),
    paddingVertical: 2,
  },
  ruleOk: {
    borderColor: `${theme.colors.success}4d`,
    backgroundColor: `${theme.colors.success}1a`,
  },
  ruleText: { color: theme.colors.muted, fontSize: 11 },
  ruleTextOk: { color: theme.colors.success },
}));
