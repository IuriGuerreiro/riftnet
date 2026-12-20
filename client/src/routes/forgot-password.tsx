import { zodResolver } from "@hookform/resolvers/zod";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";

import { useCredentials, useForgotPassword, useResetPassword } from "@/api/auth";
import { AuthError } from "@/components/auth/AuthError";
import { AuthShell } from "@/components/auth/AuthShell";
import { EmailField, NewPasswordFields } from "@/components/auth/CredentialFields";
import { Field } from "@/components/form/Field";
import { SubmitButton } from "@/components/form/SubmitButton";
import { Input } from "@/components/ui/input";
import { type ForgotForm, forgotSchema, type ResetForm, resetSchema } from "@/schemas/auth";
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
      <AuthError error={forgot.error} />
      <EmailField register={form.register} error={errors.email} />
      <SubmitButton pending={forgot.isPending}>
        {forgot.isPending ? "Sending code" : "Send code"}
      </SubmitButton>
    </form>
  );
}

function ResetStep({ email, onRestart }: { email: string; onRestart: () => void }) {
  const reset = useResetPassword();
  const login = useCredentials("login");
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
      <AuthError error={reset.error ?? login.error} />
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
      <NewPasswordFields register={form.register} errors={errors} next={next} />
      <SubmitButton pending={reset.isPending || login.isPending}>
        {reset.isPending || login.isPending ? "Resetting" : "Reset password and log in"}
      </SubmitButton>
      <p className="text-center text-xs text-muted-foreground">
        This logs you out on every other device.
      </p>
    </form>
  );
}
