import { zodResolver } from "@hookform/resolvers/zod";
import { type UsernameForm, usernameSchema } from "@riftnet/client-shared/schemas/auth";
import { useForm } from "react-hook-form";

import { useLogout, useSetUsername } from "../../api/auth";
import { Button } from "../../components/Button";
import { FormError, TextField } from "../../components/form";
import { AuthScreen } from "./AuthScreen";

export function UsernameScreen() {
  const setUsername = useSetUsername();
  const logout = useLogout();
  const form = useForm<UsernameForm>({
    resolver: zodResolver(usernameSchema),
    defaultValues: { username: "" },
  });
  const submit = form.handleSubmit(({ username }) => {
    if (!setUsername.isPending) setUsername.mutate(username);
  });

  return (
    <AuthScreen title="Pick a username" subtitle="This is how friends find you.">
      <FormError error={setUsername.error} />
      <TextField
        control={form.control}
        name="username"
        label="Username"
        prefix="@"
        placeholder="yourname"
        hint="3 to 32 characters: letters, numbers, underscores or dots."
        autoComplete="username-new"
        normalize={(text) => text.trim().toLowerCase()}
        returnKeyType="go"
        onSubmitEditing={() => void submit()}
      />
      <Button label="Continue" pending={setUsername.isPending} onPress={() => void submit()} />
      <Button
        label="Use a different account"
        variant="text"
        pending={logout.isPending}
        onPress={() => logout.mutate()}
      />
    </AuthScreen>
  );
}
