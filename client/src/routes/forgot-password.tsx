import {
  type ForgotForm,
  forgotSchema,
  type ResetForm,
  resetSchema,
} from "@adept/client-core/schemas/auth";
import { zodResolver } from "@hookform/resolvers/zod";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { CircleAlert } from "lucide-react";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";

import { useForgotPassword, useLogin, useResetPassword } from "@/api/auth";
import { AuthShell } from "@/components/auth/AuthShell";
import { Field } from "@/components/form/Field";
import { PasswordInput } from "@/components/form/PasswordInput";
import { PasswordRules } from "@/components/form/PasswordRules";
import { PasswordStrength } from "@/components/form/PasswordStrength";
import { SubmitButton } from "@/components/form/SubmitButton";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { readWorkspaceSearch } from "@/schemas/workspace";

export function ForgotPasswordPage() {
  const [email, setEmail] = useState<string | null>(null);
  return (
    <AuthShell
      title={email ? "Check your email" : "Reset your password"}
      subtitle={
        email
          ? `If ${email} has a Riftnet account, we sent it a 6-digit code. It expires in 15 minutes.`
          : "Enter your account email and we'll send you a code."
      }
      footer={
        <>
          Remembered it?{" "}
          <Link to="/login" className="font-medium text-brand-text hover:underline">
            Log in
          </Link>
        </>
      }
    >
      {email ? (
        <ResetStep email={email} onRestart={() => setEmail(null)} />
      ) : (
        <EmailStep onSent={setEmail} />
      )}
    </AuthShell>
  );
}

function Failure({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <Alert
      variant="destructive"
      className="animate-in fade-in border-destructive/30 bg-destructive/10"
    >
      <CircleAlert />
      <AlertDescription>
        {error instanceof Error ? error.message : "Something went wrong."}
      </AlertDescription>
    </Alert>
  );
}

function EmailStep({ onSent }: { onSent: (email: string) => void }) {
  const forgot = useForgotPassword();
  const form = useForm<ForgotForm>({
    resolver: zodResolver(forgotSchema),
    defaultValues: { email: "" },
  });
  const { errors } = form.formState;
  const onSubmit = form.handleSubmit(({ email }) =>
    forgot.mutate(email, { onSuccess: () => onSent(email) }),
  );
  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-5">
      <Failure error={forgot.error} />
      <Field id="email" label="Email" error={errors.email?.message}>
        <Input
          id="email"
          type="email"
          autoComplete="email"
          autoFocus
          placeholder="you@example.com"
          aria-invalid={!!errors.email}
          aria-describedby={errors.email ? "email-error" : undefined}
          className="h-11"
          {...form.register("email")}
        />
      </Field>
      <SubmitButton pending={forgot.isPending}>
        {forgot.isPending ? "Sending code" : "Send code"}
      </SubmitButton>
    </form>
  );
}

function ResetStep({ email, onRestart }: { email: string; onRestart: () => void }) {
  const reset = useResetPassword();
  const login = useLogin();
  const navigate = useNavigate();
  const { invite } = useSearch({ from: "__root__", select: readWorkspaceSearch });
  const form = useForm<ResetForm>({
    resolver: zodResolver(resetSchema),
    defaultValues: { code: "", next: "", confirm: "" },
  });
  const { errors } = form.formState;
  const next = useWatch({ control: form.control, name: "next" });

  const onSubmit = form.handleSubmit((v) =>
    reset.mutate(
      { email, code: v.code, next: v.next },
      {
        onSuccess: () =>
          login.mutate(
            { email, password: v.next },
            {
              onSuccess: (s) =>
                void navigate({ to: s.user.username ? "/" : "/username", search: { invite } }),
            },
          ),
      },
    ),
  );

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-5">
      <Failure error={reset.error ?? login.error} />
      <Field
        id="code"
        label="Code"
        error={errors.code?.message}
        aside={
          <button
            type="button"
            onClick={onRestart}
            className="text-xs text-brand-text hover:underline"
          >
            Use another email
          </button>
        }
      >
        <Input
          id="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          autoFocus
          maxLength={6}
          placeholder="123456"
          aria-invalid={!!errors.code}
          aria-describedby={errors.code ? "code-error" : undefined}
          className="h-11 font-mono tracking-[0.3em]"
          {...form.register("code")}
        />
      </Field>
      <Field id="new-password" label="New password" error={errors.next?.message}>
        <PasswordInput
          id="new-password"
          autoComplete="new-password"
          aria-invalid={!!errors.next}
          aria-describedby={errors.next ? "new-password-error" : undefined}
          {...form.register("next")}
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
          {...form.register("confirm")}
        />
      </Field>
      <SubmitButton pending={reset.isPending || login.isPending}>
        {reset.isPending || login.isPending ? "Resetting" : "Reset password and log in"}
      </SubmitButton>
      <p className="text-center text-xs text-muted-foreground">
        This logs you out on every other device.
      </p>
    </form>
  );
}
