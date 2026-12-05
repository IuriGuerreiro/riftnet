import { type UsernameForm, usernameSchema } from "@adept/client-core/schemas/auth";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm } from "react-hook-form";

import { useLogout, useSetUsername } from "../api/auth";
import { errorText } from "../api/errors";
import { AuthShell } from "../components/AuthShell";
import { ErrorBanner, Field, Input, SubmitButton, TextButton } from "../components/form";

export function UsernameScreen() {
  const setUsername = useSetUsername();
  const logout = useLogout();
  const form = useForm<UsernameForm>({
    resolver: zodResolver(usernameSchema),
    defaultValues: { username: "" },
  });
  const { errors } = form.formState;
  const onSubmit = form.handleSubmit(({ username }) => {
    if (setUsername.isPending) return;
    setUsername.mutate(username);
  });

  return (
    <AuthShell
      title="Pick a username"
      subtitle="This is how friends find you."
      footer={<TextButton onPress={() => logout.mutate()}>Use a different account</TextButton>}
    >
      {setUsername.error && <ErrorBanner message={errorText(setUsername.error)} />}
      <Field
        label="Username"
        error={errors.username?.message}
        hint="3 to 32 characters: letters, numbers, underscores or dots."
      >
        <Controller
          control={form.control}
          name="username"
          render={({ field }) => (
            <Input
              prefix="@"
              value={field.value}
              onChangeText={field.onChange}
              onBlur={field.onBlur}
              invalid={!!errors.username}
              placeholder="yourname"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="username-new"
              returnKeyType="go"
              onSubmitEditing={() => void onSubmit()}
              accessibilityLabel="Username"
            />
          )}
        />
      </Field>
      <SubmitButton pending={setUsername.isPending} onPress={() => void onSubmit()}>
        {setUsername.isPending ? "Saving" : "Continue"}
      </SubmitButton>
    </AuthShell>
  );
}
