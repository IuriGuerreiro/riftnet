import {
  type Credentials,
  loginSchema,
  PASSWORD_RULES,
  registerSchema,
} from "@adept/client-core/schemas/auth";
import { zodResolver } from "@hookform/resolvers/zod";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { Check, CircleAlert } from "lucide-react";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";

import { useLogin, useRegister } from "@/api/auth";
import { AuthShell } from "@/components/auth/AuthShell";
import { Field } from "@/components/form/Field";
import { PasswordInput } from "@/components/form/PasswordInput";
import { PasswordStrength } from "@/components/form/PasswordStrength";
import { SubmitButton } from "@/components/form/SubmitButton";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { readWorkspaceSearch } from "@/schemas/workspace";

export function LoginPage() {
  const [mode, setMode] = useState<"login" | "register">("login");
  const login = useLogin();
  const register = useRegister();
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
          ? "Log in to your Riftnet account."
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
      <form onSubmit={onSubmit} noValidate className="grid gap-5">
        {error && (
          <Alert
            variant="destructive"
            className="animate-in fade-in border-destructive/30 bg-destructive/10"
          >
            <CircleAlert />
            <AlertDescription>
              {error instanceof Error ? error.message : "Something went wrong."}
            </AlertDescription>
          </Alert>
        )}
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
        <Field id="password" label="Password" error={errors.password?.message}>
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
              <ul aria-label="Password rules" className="flex flex-wrap gap-1.5">
                {PASSWORD_RULES.map((r) => {
                  const ok = r.test(password);
                  return (
                    <li
                      key={r.label}
                      className={cn(
                        "flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]",
                        ok
                          ? "border-success/30 bg-success/10 text-success"
                          : "border-border text-muted-foreground",
                      )}
                    >
                      {ok ? <Check className="size-3" /> : <span aria-hidden>·</span>}
                      {r.label}
                      <span className="sr-only">{ok ? "(met)" : "(not met)"}</span>
                    </li>
                  );
                })}
              </ul>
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
    </AuthShell>
  );
}
