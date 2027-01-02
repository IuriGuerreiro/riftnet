import { zodResolver } from "@hookform/resolvers/zod";
import { ChevronDown, Globe, Loader2, Monitor, Smartphone } from "lucide-react";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";

import {
  type DeviceSession,
  useAccount,
  useChangeEmail,
  useChangePassword,
  useRevokeOtherSessions,
  useRevokeSession,
  useSendEmailChange,
  useSendVerification,
  useSessions,
  useVerifyEmail,
} from "@/api/auth";
import { ApiError } from "@/api/http";
import { providerLabel } from "@/api/oauth";
import { NewPasswordFields } from "@/components/auth/CredentialFields";
import { GoogleIcon } from "@/components/auth/GoogleIcon";
import { Avatar } from "@/components/Avatar";
import { Button, ConfirmDialog, ErrorText } from "@/components/form";
import { Field } from "@/components/form/Field";
import { PasswordInput } from "@/components/form/PasswordInput";
import { Input } from "@/components/ui/input";
import { formatStamp } from "@/lib/time";
import {
  type ChangePasswordForm,
  changePasswordSchema,
  codeSchema,
  loginSchema,
  setPasswordSchema,
} from "@/schemas/auth";
import { useAuth } from "@/stores/auth";

export function AccountSettings() {
  const user = useAuth((s) => s.user);
  const account = useAccount();
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Avatar userId={user?.id} size="md" />
        <div className="min-w-0">
          <h3 className="truncate font-semibold">{user?.display_name ?? user?.username}</h3>
          <p className="truncate text-sm text-muted-foreground">@{user?.username}</p>
        </div>
      </div>
      <EmailStatus />
      {account.data && (
        <details className="group border-y border-border py-5">
          <summary className="flex cursor-pointer list-none items-center gap-3 text-[15px] font-semibold">
            {account.data.has_password ? "Change password" : "Set a password"}
            <ChevronDown className="ml-auto size-4 text-muted-foreground group-open:rotate-180" />
          </summary>
          <ChangePassword />
        </details>
      )}
      <Devices />
    </div>
  );
}

function EmailStatus() {
  const account = useAccount();
  const [editing, setEditing] = useState(false);
  const [changed, setChanged] = useState(false);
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
        <p className="text-[13px] text-muted-foreground">
          Use this address to sign in or reset your password.
        </p>
      </div>
      {account.isPending && <p className="text-sm text-muted-foreground">Loading account…</p>}
      <ErrorText error={account.error} />
      {a && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-surface-1 px-4 py-3">
          <span className="min-w-0 truncate text-sm">{a.email ?? "No email"}</span>
          {a.email &&
            (a.email_verified ? (
              <span className="shrink-0 rounded-full bg-success/10 px-2 py-0.5 text-[11px] text-success">
                Verified
              </span>
            ) : (
              <span className="rounded-full bg-warning/10 px-2 py-0.5 text-[11px] text-warning">
                Not verified
              </span>
            ))}
          {!editing && a.has_password && (
            <Button
              className="ml-auto"
              size="sm"
              variant="secondary"
              onClick={() => {
                setChanged(false);
                setEditing(true);
              }}
            >
              {a.email ? "Change email" : "Add email"}
            </Button>
          )}
          {(a.providers ?? []).map((p) => (
            <span
              key={p}
              className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] px-2 py-0.5 text-[11px] text-muted-foreground"
            >
              {p === "google" && <GoogleIcon className="size-3" />}
              {providerLabel(p)} connected
            </span>
          ))}
        </div>
      )}
      {a && !a.has_password && (
        <p className="text-[13px] text-muted-foreground">
          To change your email, set a password first.
        </p>
      )}
      {changed && (
        <p role="status" className="text-sm text-success">
          Email updated. Use your new address next time you sign in.
        </p>
      )}
      {editing && (
        <ChangeEmail
          onClose={(done) => {
            setEditing(false);
            setChanged(done);
            setCode("");
          }}
        />
      )}
      {!editing && a && !a.email_verified && a.email && (
        <div className="grid max-w-md gap-3">
          <p className="text-sm text-muted-foreground">
            {send.isSuccess
              ? "We sent a new code. It expires in 15 minutes."
              : "Enter the 6-digit code from your email to verify this address."}
          </p>
          <form
            noValidate
            className="flex flex-wrap gap-2"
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

function ChangeEmail({ onClose }: { onClose: (done: boolean) => void }) {
  const send = useSendEmailChange();
  const confirm = useChangeEmail();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [problem, setProblem] = useState<string>();
  const pending = send.isPending || confirm.isPending;
  return (
    <form
      className="grid max-w-md gap-3"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        setProblem(undefined);
        if (send.isSuccess) {
          const parsed = codeSchema.safeParse(code);
          if (!parsed.success) {
            setProblem(parsed.error.issues[0]?.message);
            return;
          }
          confirm.mutate({ email, code: parsed.data }, { onSuccess: () => onClose(true) });
        } else {
          const parsed = loginSchema.safeParse({ email: email.trim(), password });
          if (!parsed.success) {
            setProblem(parsed.error.issues[0]?.message);
            return;
          }
          send.mutate(parsed.data, {
            onSuccess: () => {
              setPassword("");
              setEmail(parsed.data.email);
            },
          });
        }
      }}
    >
      {send.isSuccess ? (
        <>
          <p role="status" className="break-words text-sm text-muted-foreground">
            Enter the 6-digit code sent to <strong className="text-foreground">{email}</strong>. It
            expires in 15 minutes.
          </p>
          <Field id="change-code" label="Verification code">
            <Input
              id="change-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </Field>
        </>
      ) : (
        <>
          <Field id="new-email" label="New email">
            <Input
              id="new-email"
              type="email"
              autoComplete="email"
              disabled={pending}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Field id="email-password" label="Current password">
            <PasswordInput
              id="email-password"
              autoComplete="current-password"
              disabled={pending}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          <p className="text-xs text-muted-foreground">
            Your sign-in address stays the same until you verify the new one.
          </p>
        </>
      )}
      <ErrorText error={problem ?? send.error ?? confirm.error} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>
          {send.isSuccess ? "Confirm email" : "Send code"}
        </Button>
        {send.isSuccess && (
          <Button
            variant="secondary"
            disabled={pending}
            onClick={() => {
              send.reset();
              confirm.reset();
              setCode("");
              setProblem(undefined);
            }}
          >
            Start over
          </Button>
        )}
        <Button variant="ghost" disabled={pending} onClick={() => onClose(false)}>
          Cancel
        </Button>
      </div>
    </form>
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
    <section className="mt-2 space-y-4">
      <div>
        <p className="text-sm text-muted-foreground">
          {hasPassword
            ? "Changing it logs you out on every other device."
            : "You log in with Google. Set a password to also log in with your email."}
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
        <NewPasswordFields register={form.register} errors={errors} next={next} />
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
          <p className="text-sm text-muted-foreground">Manage where you’re signed in.</p>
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
        <ul className="divide-y divide-white/[0.04] rounded-xl bg-surface-1">
          {sessions.data.map((s) => (
            <DeviceRow key={s.id} session={s} />
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={confirming}
        title="Log out other devices?"
        confirmLabel="Log out"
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
          <span className="truncate">{session.name}</span>
          {session.current && (
            <span className="shrink-0 rounded-full bg-success/10 px-2 py-0.5 text-[11px] font-normal text-success">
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
