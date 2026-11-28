import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { http } from "@/api/http";
import {
  presenceSettings,
  presenceSettingsKey,
  type PresenceSettingsValue as Settings,
  watchOwnPresence,
} from "@/api/presence-settings";
import { usePresenceSettings } from "@/api/presence-settings-query";
import { ErrorText } from "@/components/form";
import { cn } from "@/lib/utils";
import { useAuth } from "@/stores/auth";

const OPTIONS = [
  { value: "online", label: "Online", hint: "Friends see you as available.", dot: "bg-success" },
  { value: "idle", label: "Idle", hint: "Shown as away.", dot: "bg-warning" },
  {
    value: "do_not_disturb",
    label: "Do not disturb",
    hint: "Shown as busy.",
    dot: "bg-destructive",
  },
  {
    value: "invisible",
    label: "Invisible",
    hint: "You appear offline but can still use Riftnet.",
    dot: "border-2 border-muted-foreground",
  },
] as const;

export function PresenceSettings() {
  const userId = useAuth((s) => s.user?.id);
  const queryClient = useQueryClient();
  const queryKey = presenceSettingsKey(userId);
  const query = usePresenceSettings(userId);
  useEffect(() => watchOwnPresence(queryClient, userId), [queryClient, userId]);

  const update = useMutation({
    mutationFn: async (settings: Settings) =>
      presenceSettings.parse(
        await http<unknown>("/me/settings/presence", { method: "PUT", body: settings }),
      ),
    onSuccess: async (settings) => {
      queryClient.setQueryData(queryKey, settings);
      await queryClient.invalidateQueries({ queryKey });
    },
  });

  const value = query.data?.presence ?? "online";
  return (
    <div role="radiogroup" aria-label="Status" className="grid gap-1.5">
      {OPTIONS.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          disabled={!query.data || update.isPending}
          onClick={() => {
            const result = presenceSettings.safeParse({ presence: o.value });
            if (result.success) update.mutate(result.data);
          }}
          className={cn(
            "flex items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition-colors disabled:opacity-60",
            value === o.value
              ? "bg-brand/15 ring-1 ring-brand/30 ring-inset"
              : "hover:bg-white/[0.04]",
          )}
        >
          <span className={cn("size-2.5 shrink-0 rounded-full", o.dot)} />
          <span className="flex-1">
            <span className="block font-medium">{o.label}</span>
            <span className="block text-xs text-muted-foreground">{o.hint}</span>
          </span>
        </button>
      ))}
      <ErrorText error={query.error ?? update.error} />
    </div>
  );
}
