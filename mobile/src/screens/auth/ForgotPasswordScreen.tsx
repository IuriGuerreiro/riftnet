import { zodResolver } from "@hookform/resolvers/zod";
import { useNavigation } from "@react-navigation/native";
import { type ForgotForm, forgotSchema } from "@riftnet/client-shared/schemas/auth";
import { useForm } from "react-hook-form";

import { useForgotPassword } from "../../api/auth";
import { Button } from "../../components/Button";
import { EmailField, FormError } from "../../components/form";
import { AuthScreen } from "./AuthScreen";

export function ForgotPasswordScreen() {
  const navigation = useNavigation();
  const forgot = useForgotPassword();
  const form = useForm<ForgotForm>({
    resolver: zodResolver(forgotSchema),
    defaultValues: { email: "" },
  });
  const submit = form.handleSubmit(({ email }) => {
    if (forgot.isPending) return;
    forgot.mutate(email, {
      onSuccess: () => navigation.navigate("ResetPassword", { email }),
    });
  });

  return (
    <AuthScreen
      title="Reset your password"
      subtitle="Enter your account email and we'll send you a code."
    >
      <FormError error={forgot.error} />
      <EmailField
        control={form.control}
        name="email"
        returnKeyType="send"
        onSubmitEditing={() => void submit()}
      />
      <Button label="Send code" pending={forgot.isPending} onPress={() => void submit()} />
    </AuthScreen>
  );
}
