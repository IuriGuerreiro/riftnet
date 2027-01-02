import { useEffect, useState } from "react";

import { Button, ErrorText } from "@/components/form";
import { SettingSwitch } from "@/features/settings/SettingSwitch";
import { platform } from "@/platform";

import { osPermission, type Permission, requestOsPermission } from "./deliver";
import { DEFAULT_SERVER_PREFS, type PreviewMode, type ServerPrefs } from "./policy";
import { useNotificationPrefs } from "./prefs";

const CATEGORIES: [keyof ServerPrefs, string, string][] = [
  ["messages", "Messages", "Direct and group messages from unmuted chats."],
  ["incoming_calls", "Incoming calls", "Voice calls from people and groups."],
  ["friend_requests", "Friend requests", "New requests to add you as a friend."],
  ["friend_activity", "Friend activity", "When a friend starts playing or streaming."],
];

const PREVIEWS: { value: PreviewMode; label: string }[] = [
  { value: "full", label: "Name and message" },
  { value: "sender", label: "Name only" },
  { value: "hidden", label: "Hide both" },
];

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
    <div className="space-y-6">
      <section className="space-y-1">
        <h3 className="text-[15px] font-semibold">Notify me about</h3>
        <p className="text-xs text-muted-foreground">
          Applies across devices. Do not disturb silences these alerts.
        </p>
        <div className="divide-y divide-border/60">
          {CATEGORIES.map(([key, label, hint]) => (
            <SettingSwitch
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

      <section className="space-y-1">
        <h3 className="text-[15px] font-semibold">On this device</h3>
        <div className="divide-y divide-border/60">
          <SettingSwitch
            label="Desktop notifications"
            hint="Show alerts while Riftnet is in the background."
            checked={local.desktop}
            onChange={(desktop) => setLocal({ desktop })}
          />
          <SettingSwitch
            label="Notification sound"
            hint="Play a sound with desktop alerts."
            checked={local.sound}
            onChange={(sound) => setLocal({ sound })}
          />
        </div>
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

      <section className="space-y-1">
        <h3 className="text-[15px] font-semibold">Notification previews</h3>
        <p className="text-[13px] text-muted-foreground">
          Choose what people can see on your screen when a message arrives.
        </p>
        <div
          role="radiogroup"
          aria-label="Notification content"
          className="mt-3 flex flex-wrap gap-2"
        >
          {PREVIEWS.map((o) => (
            <label
              key={o.value}
              className="flex cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm has-checked:border-brand has-checked:bg-brand/10"
            >
              <input
                type="radio"
                name="notification-preview"
                checked={local.preview === o.value}
                onChange={() => setLocal({ preview: o.value })}
                className="accent-[var(--rift-violet)]"
              />
              {o.label}
            </label>
          ))}
        </div>
      </section>
    </div>
  );
}
