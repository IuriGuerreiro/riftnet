import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { http } from "../api/http";
import {
  presenceSettings,
  presenceSettingsKey,
  type PresenceSettingsValue as Settings,
  watchOwnPresence,
} from "../api/presence-settings";
import { usePresenceSettings } from "../api/presence-settings-query";
import { useAuth } from "../stores/auth";
import { ErrorText, fieldClass } from "./legacy-ui";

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

  return (
    <label className="block space-y-1.5 text-xs font-semibold uppercase text-fg-muted">
      Status
      <select
        className={`${fieldClass} normal-case font-normal`}
        value={query.data?.presence ?? "online"}
        disabled={!query.data || update.isPending}
        onChange={(e) => {
          const result = presenceSettings.safeParse({ presence: e.target.value });
          if (result.success) update.mutate(result.data);
        }}
      >
        <option value="online">Online</option>
        <option value="idle">Idle</option>
        <option value="do_not_disturb">Do not disturb</option>
        <option value="invisible">Invisible</option>
      </select>
      <ErrorText error={query.error ?? update.error} />
    </label>
  );
}
