import { zodResolver } from "@hookform/resolvers/zod";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";

import { useCredentials } from "@/api/auth";
import { AuthError } from "@/components/auth/AuthError";
import { AuthShell } from "@/components/auth/AuthShell";
import { EmailField } from "@/components/auth/CredentialFields";
import { OAuthButtons } from "@/components/auth/OAuthButtons";
import { Field } from "@/components/form/Field";
import { PasswordInput } from "@/components/form/PasswordInput";
import { PasswordRules } from "@/components/form/PasswordRules";
import { PasswordStrength } from "@/components/form/PasswordStrength";
import { SubmitButton } from "@/components/form/SubmitButton";
import { isDesktop } from "@/platform/desktop";
import { type Credentials, loginSchema, registerSchema } from "@/schemas/auth";
import { readWorkspaceSearch } from "@/schemas/workspace";

export function LoginPage() {
  const [mode, setMode] = useState<"login" | "register">("login");
  const login = useCredentials("login");
  const register = useCredentials("register");
  const action = mode === "login" ? login : register;
  const navigate = useNavigate();
  const { invite } = useSearch({ from: "__root__", select: readWorkspaceSearch });

  const form = useForm<Credentials>({
    resolver: zodResolver(mode === "login" ? loginSchema : registerSchema),
    defaultValues: { email: "", password: "" },
  });
  const { errors } = form.formState;
  const password = useWatch({ control: form.control, name: "password" });
  const onSubmit = form.handleSubmit((values) =>
    action.mutate(values, {
      onSuccess: (s) =>
        void navigate({ to: s.user.username ? "/" : "/username", search: { invite } }),
    }),
  );
  const switchMode = () => {
    login.reset();
    register.reset();
    form.clearErrors();
    setMode(mode === "login" ? "register" : "login");
  };
  const error = action.error;

  return (
    <AuthShell
      title={mode === "login" ? "Welcome back" : "Create your account"}
      subtitle={
        mode === "login"
          ? isDesktop
            ? "Log in to your Riftnet account."
            : "You'll need to sign in again if you reload or close this tab."
          : "It takes a minute. You'll pick a username next."
      }
      footer={
        <>
          {mode === "login" ? "New to Riftnet? " : "Already have an account? "}
          <button
            type="button"
            onClick={switchMode}
            className="font-medium text-brand-text hover:underline"
          >
            {mode === "login" ? "Create an account" : "Log in"}
          </button>
        </>
      }
    >
      <>
        <form onSubmit={onSubmit} noValidate className="grid gap-5">
          <AuthError error={error} />
          <EmailField register={form.register} error={errors.email} />
          <Field
            id="password"
            label="Password"
            error={errors.password?.message}
            aside={
              mode === "login" && (
                <Link
                  to="/forgot-password"
                  search={{ invite }}
                  className="text-xs text-brand-text hover:underline"
                >
                  Forgot password?
                </Link>
              )
            }
          >
            <PasswordInput
              id="password"
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              aria-invalid={!!errors.password}
              aria-describedby={errors.password ? "password-error" : undefined}
              {...form.register("password")}
            />
            {mode === "register" && (
              <>
                <PasswordStrength password={password} />
                <PasswordRules password={password} />
              </>
            )}
          </Field>
          <SubmitButton pending={action.isPending}>
            {mode === "login"
              ? action.isPending
                ? "Logging in"
                : "Log in"
              : action.isPending
                ? "Creating account"
                : "Create account"}
          </SubmitButton>
        </form>
        <div className="mt-5">
          <OAuthButtons />
        </div>
      </>
    </AuthShell>
  );
}
