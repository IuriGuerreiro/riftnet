import { zodResolver } from "@hookform/resolvers/zod";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { type ResetForm, resetSchema } from "@riftnet/client-shared/schemas/auth";
import { useRef } from "react";
import { useForm, useWatch } from "react-hook-form";

import { useCredentials, useResetPassword } from "../../api/auth";
import { Button } from "../../components/Button";
import { FormError, type InputRef, PasswordRules, TextField } from "../../components/form";
import type { RootParams } from "../../navigation/types";
import { AuthScreen } from "./AuthScreen";

export function ResetPasswordScreen({
  route,
}: NativeStackScreenProps<RootParams, "ResetPassword">) {
  const { email } = route.params;
  const reset = useResetPassword();
  const login = useCredentials("login");
  const nextRef = useRef<InputRef>(null);
  const confirmRef = useRef<InputRef>(null);
  const form = useForm<ResetForm>({
    resolver: zodResolver(resetSchema),
    defaultValues: { code: "", next: "", confirm: "" },
  });
  const next = useWatch({ control: form.control, name: "next" });
  const pending = reset.isPending || login.isPending;

  const submit = form.handleSubmit((v) => {
    if (pending) return;
    const logIn = () => login.mutate({ email, password: v.next });
    if (reset.isSuccess) logIn();
    else reset.mutate({ email, code: v.code, next: v.next }, { onSuccess: logIn });
  });

  return (
    <AuthScreen
      title="Check your email"
      subtitle={`If ${email} has a Riftnet account, we sent it a 6-digit code. It expires in 15 minutes.`}
    >
      <FormError error={reset.error ?? login.error} />
      <TextField
        control={form.control}
        name="code"
        label="Code"
        placeholder="123456"
        keyboardType="number-pad"
        autoComplete="one-time-code"
        maxLength={6}
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => nextRef.current?.focus()}
      />
      <TextField
        ref={nextRef}
        control={form.control}
        name="next"
        label="New password"
        password
        autoComplete="new-password"
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => confirmRef.current?.focus()}
      />
      <PasswordRules password={next} />
      <TextField
        ref={confirmRef}
        control={form.control}
        name="confirm"
        label="Confirm new password"
        hint="This logs you out on every other device."
        password
        autoComplete="new-password"
        returnKeyType="go"
        onSubmitEditing={() => void submit()}
      />
      <Button label="Reset password and log in" pending={pending} onPress={() => void submit()} />
    </AuthScreen>
  );
}
