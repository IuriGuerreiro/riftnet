import type { FieldError, FieldErrors, UseFormRegisterReturn } from "react-hook-form";

import { Field } from "@/components/form/Field";
import { PasswordInput } from "@/components/form/PasswordInput";
import { PasswordRules } from "@/components/form/PasswordRules";
import { PasswordStrength } from "@/components/form/PasswordStrength";
import { Input } from "@/components/ui/input";
import type { ResetForm } from "@/schemas/auth";

export function EmailField({
  register,
  error,
}: {
  register: (name: "email") => UseFormRegisterReturn;
  error?: FieldError;
}) {
  return (
    <Field id="email" label="Email" error={error?.message}>
      <Input
        id="email"
        type="email"
        autoComplete="email"
        autoFocus
        placeholder="you@example.com"
        aria-invalid={!!error}
        aria-describedby={error ? "email-error" : undefined}
        className="h-11"
        {...register("email")}
      />
    </Field>
  );
}

type PasswordPair = Pick<ResetForm, "next" | "confirm">;
export function NewPasswordFields({
  register,
  errors,
  next,
}: {
  register: (name: keyof PasswordPair) => UseFormRegisterReturn;
  errors: FieldErrors<PasswordPair>;
  next: string;
}) {
  return (
    <>
      <Field id="new-password" label="New password" error={errors.next?.message}>
        <PasswordInput
          id="new-password"
          autoComplete="new-password"
          aria-invalid={!!errors.next}
          aria-describedby={errors.next ? "new-password-error" : undefined}
          {...register("next")}
        />
        <PasswordStrength password={next} />
        {next && <PasswordRules password={next} />}
      </Field>
      <Field id="confirm-password" label="Confirm new password" error={errors.confirm?.message}>
        <PasswordInput
          id="confirm-password"
          autoComplete="new-password"
          aria-invalid={!!errors.confirm}
          aria-describedby={errors.confirm ? "confirm-password-error" : undefined}
          {...register("confirm")}
        />
      </Field>
    </>
  );
}
