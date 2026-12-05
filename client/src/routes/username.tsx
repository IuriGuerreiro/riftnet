import { type UsernameForm, usernameSchema } from "@adept/client-core/schemas/auth";
import { zodResolver } from "@hookform/resolvers/zod";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { CircleAlert } from "lucide-react";
import { useForm, useWatch } from "react-hook-form";

import { useSetUsername } from "@/api/auth";
import { AuthShell } from "@/components/auth/AuthShell";
import { Field } from "@/components/form/Field";
import { SubmitButton } from "@/components/form/SubmitButton";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { readWorkspaceSearch } from "@/schemas/workspace";

function ProfilePreview({ name }: { name: string }) {
  const initial = name.at(0)?.toUpperCase() ?? "?";
  return (
    <div className="flex items-center gap-3 rounded-xl border border-border bg-surface-1 p-3">
      <div className="relative">
        <div className="grid size-11 place-items-center rounded-full bg-brand/20 text-base font-semibold text-brand-text">
          {initial}
        </div>
        <span className="absolute -right-0.5 -bottom-0.5 size-3.5 rounded-full border-[3px] border-surface-1 bg-success" />
      </div>
      <div className="min-w-0">
        <p className={cn("truncate text-sm font-semibold", !name && "text-muted-foreground")}>
          {name || "yourname"}
        </p>
        <p className="truncate text-xs text-muted-foreground">@{name || "yourname"} · Online</p>
      </div>
      <span className="ml-auto text-[11px] tracking-wide text-muted-foreground/70 uppercase">
        Preview
      </span>
    </div>
  );
}

export function UsernamePage() {
  const setUsername = useSetUsername();
  const navigate = useNavigate();
  const { invite } = useSearch({ from: "__root__", select: readWorkspaceSearch });
  const form = useForm<UsernameForm>({
    resolver: zodResolver(usernameSchema),
    defaultValues: { username: "" },
  });
  const { errors } = form.formState;
  const username = useWatch({ control: form.control, name: "username" });
  const display = username.trim().toLowerCase();

  const onSubmit = form.handleSubmit(({ username: name }) =>
    setUsername.mutate(name, {
      onSuccess: () => void navigate({ to: "/", search: { invite } }),
    }),
  );

  return (
    <AuthShell title="Pick a username" subtitle="This is how friends find you.">
      <form onSubmit={onSubmit} noValidate className="grid gap-6">
        {setUsername.error && (
          <Alert
            variant="destructive"
            className="animate-in fade-in border-destructive/30 bg-destructive/10"
          >
            <CircleAlert />
            <AlertDescription>{setUsername.error.message}</AlertDescription>
          </Alert>
        )}
        <Field
          id="username"
          label="Username"
          error={errors.username?.message}
          hint="3 to 32 characters: letters, numbers, underscores or dots."
        >
          <div className="relative">
            <span className="pointer-events-none absolute inset-y-0 left-3 grid place-items-center text-muted-foreground">
              @
            </span>
            <Input
              id="username"
              autoFocus
              autoComplete="username"
              spellCheck={false}
              placeholder="yourname"
              aria-invalid={!!errors.username}
              aria-describedby={errors.username ? "username-error" : "username-hint"}
              className="h-11 pl-7"
              {...form.register("username")}
            />
          </div>
        </Field>
        <ProfilePreview name={display} />
        <SubmitButton pending={setUsername.isPending}>Continue</SubmitButton>
      </form>
    </AuthShell>
  );
}
