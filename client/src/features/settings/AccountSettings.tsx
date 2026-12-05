import { zodResolver } from "@hookform/resolvers/zod";
import { Globe, Loader2, Monitor, Smartphone } from "lucide-react";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";

import {
  type DeviceSession,
  useAccount,
  useChangePassword,
  useRevokeOtherSessions,
  useRevokeSession,
  useSendVerification,
  useSessions,
  useVerifyEmail,
} from "@/api/auth";
import { ApiError } from "@/api/http";
import { providerLabel } from "@/api/oauth";
import { Button, ConfirmDialog, ErrorText } from "@/components/form";
import { Field } from "@/components/form/Field";
import { PasswordInput } from "@/components/form/PasswordInput";
import { PasswordRules } from "@/components/form/PasswordRules";
import { PasswordStrength } from "@/components/form/PasswordStrength";
import { Input } from "@/components/ui/input";
import { formatStamp } from "@/lib/time";
import {
  type ChangePasswordForm,
  changePasswordSchema,
  codeSchema,
  setPasswordSchema,
} from "@/schemas/auth";

export function AccountSettings() {
  return (
    <div className="space-y-10">
      <EmailStatus />
      <ChangePassword />
      <Devices />
    </div>
  );
}

function EmailStatus() {
  const account = useAccount();
  const send = useSendVerification();
  const verify = useVerifyEmail();
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState<string | null>(null);
  const a = account.data;

  const submit = () => {
    const parsed = codeSchema.safeParse(code);
    if (!parsed.success) {
      setCodeError(parsed.error.issues[0]?.message ?? "Invalid code");
      return;
    }
    setCodeError(null);
    verify.mutate(parsed.data, { onSuccess: () => setCode("") });
  };

  return (
    <section className="space-y-4">
      <div>
        <h3 className="text-[15px] font-semibold">Email</h3>
        <p className="text-sm text-muted-foreground">Used to log in and to reset your password.</p>
      </div>
      <ErrorText error={account.error} />
      {a && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-white/[0.03] px-4 py-3">
          <span className="min-w-0 truncate text-sm">{a.email ?? "No email"}</span>
          {a.email_verified ? (
            <span className="rounded-full bg-success/10 px-2 py-0.5 text-[11px] text-success">
              Verified
            </span>
          ) : (
            <span className="rounded-full bg-warning/10 px-2 py-0.5 text-[11px] text-warning">
              Not verified
            </span>
          )}
          {a.providers.map((p) => (
            <span
              key={p}
              className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[11px] text-muted-foreground"
            >
              {providerLabel(p)} connected
            </span>
          ))}
        </div>
      )}
      {a && !a.email_verified && a.email && (
        <div className="grid max-w-md gap-3">
          <p className="text-sm text-muted-foreground">
            {send.isSuccess
              ? "We sent a new code. It expires in 15 minutes."
              : "We emailed you a 6-digit code when you signed up. Enter it here, or send a new one."}
          </p>
          <form
            noValidate
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <Input
              aria-label="Verification code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              placeholder="123456"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className="w-36 font-mono tracking-[0.3em]"
            />
            <Button type="submit" disabled={verify.isPending}>
              Verify
            </Button>
            <Button variant="ghost" disabled={send.isPending} onClick={() => send.mutate()}>
              Send new code
            </Button>
          </form>
          <ErrorText error={codeError ?? verify.error ?? send.error} />
        </div>
      )}
    </section>
  );
}

function ChangePassword() {
  const account = useAccount();
  const hasPassword = account.data?.has_password ?? true;
  const change = useChangePassword();
  const [done, setDone] = useState(false);
  const form = useForm<ChangePasswordForm>({
    resolver: zodResolver(hasPassword ? changePasswordSchema : setPasswordSchema),
    defaultValues: { current: "", next: "", confirm: "" },
  });
  const { errors } = form.formState;
  const next = useWatch({ control: form.control, name: "next" });

  const onSubmit = form.handleSubmit((v) => {
    setDone(false);
    change.mutate(v, {
      onSuccess: () => {
        form.reset();
        setDone(true);
      },
      onError: (err) => {
        if (err instanceof ApiError && err.code === "wrong_password") {
          form.setError("current", { message: "That's not your current password" });
        } else if (err instanceof ApiError && err.code === "weak_password") {
          form.setError("next", { message: err.message });
        }
      },
    });
  });
  const shownError =
    change.error instanceof ApiError &&
    ["wrong_password", "weak_password"].includes(change.error.code)
      ? null
      : change.error;

  return (
    <section className="space-y-4">
      <div>
        <h3 className="text-[15px] font-semibold">Password</h3>
        <p className="text-sm text-muted-foreground">
          {hasPassword
            ? "Changing it logs you out on every other device."
            : "You log in with Google or GitHub. Set a password to also log in with your email."}
        </p>
      </div>
      <form onSubmit={onSubmit} noValidate className="grid max-w-md gap-4">
        {hasPassword && (
          <Field id="current-password" label="Current password" error={errors.current?.message}>
            <PasswordInput
              id="current-password"
              autoComplete="current-password"
              aria-invalid={!!errors.current}
              aria-describedby={errors.current ? "current-password-error" : undefined}
              {...form.register("current")}
            />
          </Field>
        )}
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
        <ErrorText error={shownError} />
        {done && (
          <p role="status" className="text-sm text-success">
            Password saved. Other devices were logged out.
          </p>
        )}
        <div>
          <Button type="submit" disabled={change.isPending}>
            {change.isPending && <Loader2 className="size-4 animate-spin" />}
            {hasPassword ? "Change password" : "Set password"}
          </Button>
        </div>
      </form>
    </section>
  );
}

const PLATFORM_ICON: Partial<Record<string, typeof Monitor>> = {
  desktop: Monitor,
  web: Globe,
  mobile: Smartphone,
};

function Devices() {
  const sessions = useSessions();
  const revokeOthers = useRevokeOtherSessions();
  const [confirming, setConfirming] = useState(false);
  const others = sessions.data?.filter((s) => !s.current).length ?? 0;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-[15px] font-semibold">Devices</h3>
          <p className="text-sm text-muted-foreground">Where you're logged in right now.</p>
        </div>
        {others > 0 && (
          <Button size="sm" variant="secondary" onClick={() => setConfirming(true)}>
            Log out all other devices
          </Button>
        )}
      </div>
      {sessions.isPending && <p className="text-sm text-muted-foreground">Loading devices…</p>}
      <ErrorText error={sessions.error ?? revokeOthers.error} />
      {sessions.data && (
        <ul className="divide-y divide-white/[0.04] rounded-xl bg-white/[0.03]">
          {sessions.data.map((s) => (
            <DeviceRow key={s.id} session={s} />
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={confirming}
        title="Log out other devices?"
        confirmLabel="Log out"
        danger
        onClose={() => setConfirming(false)}
        onConfirm={() => {
          setConfirming(false);
          revokeOthers.mutate();
        }}
      >
        {others === 1
          ? "1 other device will be logged out right away."
          : `${others} other devices will be logged out right away.`}
      </ConfirmDialog>
    </section>
  );
}

function DeviceRow({ session }: { session: DeviceSession }) {
  const revoke = useRevokeSession();
  const Icon = PLATFORM_ICON[session.platform] ?? Monitor;
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <Icon className="size-5 shrink-0 text-muted-foreground" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 truncate text-sm font-medium">
          {session.name}
          {session.current && (
            <span className="rounded-full bg-success/10 px-2 py-0.5 text-[11px] font-normal text-success">
              This device
            </span>
          )}
        </p>
        <p className="text-xs text-muted-foreground">
          <span className="capitalize">{session.platform}</span> · last active{" "}
          {formatStamp(new Date(session.last_seen_at * 1000)).toLowerCase()}
        </p>
        <ErrorText error={revoke.error} />
      </div>
      {!session.current && (
        <Button
          size="sm"
          variant="ghost"
          className="hover:text-destructive"
          disabled={revoke.isPending}
          onClick={() => revoke.mutate(session.id)}
        >
          Log out
        </Button>
      )}
    </li>
  );
}
