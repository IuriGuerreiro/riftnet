import { Download, RotateCw, X } from "lucide-react";
import { useEffect } from "react";

import { Button } from "@/components/form";
import { cn } from "@/lib/utils";

import { desktopUpdatesEnabled, type UpdateChannel, useDesktopUpdates } from "./updates";

export function DesktopUpdateBanner() {
  if (!desktopUpdatesEnabled) return null;
  return <StartupUpdateCheck />;
}

function StartupUpdateCheck() {
  const checkForUpdate = useDesktopUpdates((state) => state.checkForUpdate);

  useEffect(() => {
    void checkForUpdate(true);
  }, [checkForUpdate]);

  return <UpdateBar />;
}

const barButton = "rounded-md bg-white/20 px-2 py-1 font-semibold";

function UpdateBar() {
  const { status, checkForUpdate, dismiss, install, restart } = useDesktopUpdates();
  if (status.kind === "idle" || status.kind === "checking" || status.kind === "current") {
    return null;
  }
  return (
    <section
      aria-label="Desktop updates"
      className="flex min-h-9 shrink-0 flex-wrap items-center justify-center gap-3 bg-brand-fill px-4 py-1.5 text-xs font-medium text-white"
    >
      <Download className="size-4" />
      <p role="status">
        {status.kind === "available" &&
          `Riftnet ${status.update.version} is available. The app may restart during installation.`}
        {status.kind === "installing" &&
          (status.percent === null
            ? "Downloading the update…"
            : status.percent === 100
              ? "Verifying and installing the update…"
              : `Downloading the update… ${status.percent}%`)}
        {status.kind === "installed" &&
          (status.restartFailed ? "Close and reopen the app to finish updating." : "Update ready.")}
        {status.kind === "failed" && status.message}
      </p>
      {status.kind === "available" && (
        <button type="button" className={barButton} onClick={() => void install()}>
          Update
        </button>
      )}
      {status.kind === "installed" && (
        <button
          type="button"
          className={`${barButton} flex items-center gap-1`}
          onClick={() => void restart()}
        >
          <RotateCw className="size-3" /> Restart
        </button>
      )}
      {status.kind === "failed" && (
        <button type="button" className={barButton} onClick={() => void checkForUpdate()}>
          Try again
        </button>
      )}
      {(status.kind === "available" || status.kind === "failed") && (
        <button type="button" aria-label="Later" title="Later" onClick={dismiss}>
          <X className="size-4" />
        </button>
      )}
    </section>
  );
}

function UpdateDetails({ className = "" }: { className?: string }) {
  const { status, checkForUpdate, dismiss, install, restart } = useDesktopUpdates();

  if (status.kind === "idle" || status.kind === "checking" || status.kind === "current") {
    return null;
  }

  return (
    <section
      aria-label="Desktop updates"
      className={`flex shrink-0 flex-wrap items-center gap-2 text-sm ${className}`}
    >
      {status.kind === "available" && (
        <>
          <p role="status" className="mr-auto">
            Version {status.update.version} is available. The app may restart during installation.
          </p>
          <Button variant="ghost" size="sm" onClick={dismiss}>
            Later
          </Button>
          <Button size="sm" onClick={() => void install()}>
            Update now
          </Button>
          {status.update.body && (
            <details className="basis-full">
              <summary className="cursor-pointer text-fg-muted">Release notes</summary>
              <p className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words">
                {status.update.body}
              </p>
            </details>
          )}
        </>
      )}
      {status.kind === "installing" && (
        <p role="status">
          {status.percent === null
            ? "Downloading update…"
            : status.percent === 100
              ? "Verifying and installing update…"
              : `Downloading update… ${status.percent}%`}
        </p>
      )}
      {status.kind === "installed" && (
        <>
          <p role="status" className="mr-auto">
            {status.restartFailed
              ? "Close and reopen the app to finish updating."
              : "Update installed. Restart to use the new version."}
          </p>
          <Button size="sm" onClick={() => void restart()}>
            Restart app
          </Button>
        </>
      )}
      {status.kind === "failed" && (
        <>
          <p role="status" className="mr-auto">
            {status.message}
          </p>
          <Button size="sm" variant="secondary" onClick={() => void checkForUpdate()}>
            Try again
          </Button>
          <Button size="sm" variant="ghost" onClick={dismiss}>
            Dismiss
          </Button>
        </>
      )}
    </section>
  );
}

export function DesktopUpdateSettings() {
  const { status, channel, checkForUpdate } = useDesktopUpdates();
  if (!desktopUpdatesEnabled) return null;
  const busy = status.kind !== "idle" && status.kind !== "checking" && status.kind !== "current";

  return (
    <div className="space-y-3">
      <UpdateChannelPicker />
      {busy ? (
        <UpdateDetails />
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={status.kind === "checking"}
            onClick={() => void checkForUpdate()}
          >
            Check for updates
          </Button>
          <span role="status" className="text-xs text-fg-muted">
            {status.kind === "checking" && "Checking…"}
            {status.kind === "current" &&
              (status.empty
                ? `No ${channel === "nightly" ? "nightly" : "stable"} release yet.`
                : "You’re up to date.")}
          </span>
        </div>
      )}
    </div>
  );
}

const CHANNELS: { value: UpdateChannel; label: string; hint: string }[] = [
  { value: "stable", label: "Stable", hint: "Tested releases." },
  { value: "nightly", label: "Nightly", hint: "The latest build from main. May be broken." },
];

function UpdateChannelPicker() {
  const { channel, buildChannel, status, loadChannel, setChannel } = useDesktopUpdates();

  useEffect(() => {
    void loadChannel().catch(() => {});
  }, [loadChannel]);

  const locked = !channel || status.kind === "installing" || status.kind === "installed";
  return (
    <div className="space-y-1.5">
      <div role="radiogroup" aria-label="Update channel" className="grid gap-1.5 sm:grid-cols-2">
        {CHANNELS.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={channel === o.value}
            disabled={locked}
            onClick={() => setChannel(o.value)}
            className={cn(
              "rounded-lg px-3 py-2.5 text-left text-sm transition-colors disabled:opacity-60",
              channel === o.value
                ? "bg-brand/15 ring-1 ring-brand/30 ring-inset"
                : "hover:bg-white/[0.04]",
            )}
          >
            <span className="block font-medium">{o.label}</span>
            <span className="block text-xs text-muted-foreground">{o.hint}</span>
          </button>
        ))}
      </div>
      {buildChannel === "nightly" && channel === "stable" && (
        <p className="text-xs text-muted-foreground">
          The latest stable release may be older than this nightly. Installing it moves you back.
        </p>
      )}
    </div>
  );
}
