import { useEffect, useState } from "react";

import { Button, ErrorText } from "@/components/form";
import { cn } from "@/lib/utils";
import { platform } from "@/platform";

import { osPermission, type Permission, requestOsPermission } from "./deliver";
import { DEFAULT_SERVER_PREFS, type PreviewMode, type ServerPrefs } from "./policy";
import { useNotificationPrefs } from "./prefs";

const CATEGORIES: [keyof ServerPrefs, string, string][] = [
  ["messages", "Messages", "New direct and group messages, unless the chat is muted."],
  ["incoming_calls", "Incoming calls", "When someone calls you."],
  ["friend_requests", "Friend requests", "When someone sends you a friend request."],
  ["friend_activity", "Friends starting games", "When a friend starts playing or streaming."],
];

const PREVIEWS: { value: PreviewMode; label: string; hint: string }[] = [
  { value: "full", label: "Name and message", hint: "Show who it's from and what they said." },
  { value: "sender", label: "Name only", hint: "Show who it's from, hide the message." },
  { value: "hidden", label: "Nothing", hint: "Only say that something happened." },
];

function Toggle({
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm hover:bg-white/[0.03]">
      <span className="flex-1">
        <span className="block font-medium">{label}</span>
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </span>
      <input
        type="checkbox"
        role="switch"
        className="size-4 accent-[var(--rift-violet)]"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.currentTarget.checked)}
      />
    </label>
  );
}

const PERMISSION_TEXT: Record<Permission, string> = {
  granted: "Allowed by your browser.",
  default: "Your browser hasn't been asked yet.",
  denied: "Blocked by your browser. Allow notifications for this site in its settings.",
  unsupported: "This browser can't show notifications here. They need HTTPS.",
};

export function NotificationSettings() {
  const { server, error, local, load, update, setLocal } = useNotificationPrefs();
  const [permission, setPermission] = useState<Permission>(osPermission);
  useEffect(() => {
    void load();
  }, [load]);
  const prefs = server ?? DEFAULT_SERVER_PREFS;

  return (
    <div className="space-y-8">
      <section className="space-y-2">
        <h3 className="text-[15px] font-semibold">Notify me about</h3>
        <p className="text-xs text-muted-foreground">
          Saved to your account. Do not disturb silences everything.
        </p>
        <div className="grid gap-0.5">
          {CATEGORIES.map(([key, label, hint]) => (
            <Toggle
              key={key}
              label={label}
              hint={hint}
              checked={prefs[key]}
              disabled={!server}
              onChange={(checked) => void update({ [key]: checked })}
            />
          ))}
        </div>
        <ErrorText error={error} />
      </section>

      <section className="space-y-2">
        <h3 className="text-[15px] font-semibold">On this device</h3>
        <Toggle
          label="Desktop notifications"
          hint="Show system popups when Riftnet is in the background."
          checked={local.desktop}
          onChange={(desktop) => setLocal({ desktop })}
        />
        <Toggle
          label="Notification sound"
          hint="Let the system play its sound for popups."
          checked={local.sound}
          onChange={(sound) => setLocal({ sound })}
        />
        {platform.kind === "web" && local.desktop && (
          <div className="flex items-center gap-3 px-3 text-xs text-muted-foreground">
            <span className="flex-1">{PERMISSION_TEXT[permission]}</span>
            {permission === "default" && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => void requestOsPermission().then(setPermission)}
              >
                Allow
              </Button>
            )}
          </div>
        )}
      </section>

      <section className="space-y-2">
        <h3 className="text-[15px] font-semibold">Privacy</h3>
        <p className="text-xs text-muted-foreground">
          What popups show. Others may see them on your screen or lock screen.
        </p>
        <div role="radiogroup" aria-label="Notification content" className="grid gap-1.5">
          {PREVIEWS.map((o) => (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={local.preview === o.value}
              onClick={() => setLocal({ preview: o.value })}
              className={cn(
                "rounded-lg px-3 py-2.5 text-left text-sm transition-colors",
                local.preview === o.value
                  ? "bg-brand/15 ring-1 ring-brand/30 ring-inset"
                  : "hover:bg-white/[0.04]",
              )}
            >
              <span className="block font-medium">{o.label}</span>
              <span className="block text-xs text-muted-foreground">{o.hint}</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
