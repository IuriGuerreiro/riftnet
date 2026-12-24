import { zodResolver } from "@hookform/resolvers/zod";
import { useNavigation } from "@react-navigation/native";
import { type Credentials, loginSchema, registerSchema } from "@riftnet/client-shared/schemas/auth";
import { useRef } from "react";
import { useForm, useWatch } from "react-hook-form";

import { useCredentials } from "../../api/auth";
import { Button } from "../../components/Button";
import { FormError, type InputRef, PasswordRules, TextField } from "../../components/form";
import { AuthScreen } from "./AuthScreen";

export function LoginScreen() {
  return <CredentialsScreen mode="login" />;
}

export function RegisterScreen() {
  return <CredentialsScreen mode="register" />;
}

function CredentialsScreen({ mode }: { mode: "login" | "register" }) {
  const navigation = useNavigation();
  const action = useCredentials(mode);
  const passwordRef = useRef<InputRef>(null);
  const isLogin = mode === "login";
  const form = useForm<Credentials>({
    resolver: zodResolver(isLogin ? loginSchema : registerSchema),
    defaultValues: { email: "", password: "" },
  });
  const password = useWatch({ control: form.control, name: "password" });
  const submit = form.handleSubmit((values) => {
    if (!action.isPending) action.mutate(values);
  });

  return (
    <AuthScreen
      title={isLogin ? "Welcome back" : "Create your account"}
      subtitle={
        isLogin
          ? "Log in to your Riftnet account."
          : "It takes a minute. You'll pick a username next."
      }
    >
      <FormError error={action.error} />
      <TextField
        control={form.control}
        name="email"
        label="Email"
        placeholder="you@example.com"
        keyboardType="email-address"
        autoComplete="email"
        normalize={(text) => text.trim()}
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => passwordRef.current?.focus()}
      />
      <TextField
        ref={passwordRef}
        control={form.control}
        name="password"
        label="Password"
        password
        autoComplete={isLogin ? "current-password" : "new-password"}
        returnKeyType="go"
        onSubmitEditing={() => void submit()}
      />
      {!isLogin && <PasswordRules password={password} />}
      <Button
        label={isLogin ? "Log in" : "Create account"}
        pending={action.isPending}
        onPress={() => void submit()}
      />
      {isLogin && (
        <Button
          label="Forgot your password?"
          variant="text"
          onPress={() => navigation.navigate("ForgotPassword")}
        />
      )}
    </AuthScreen>
  );
}
