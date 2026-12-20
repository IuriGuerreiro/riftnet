import { useQuery } from "@tanstack/react-query";

import { http } from "./http";
import { presenceSettings, presenceSettingsKey } from "./presence-settings";

export async function fetchPresenceSettings() {
  return presenceSettings.parse(await http<unknown>("/me/settings/presence"));
}

export function usePresenceSettings(userId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: presenceSettingsKey(userId),
    enabled: enabled && !!userId,
    refetchOnMount: "always",
    queryFn: fetchPresenceSettings,
  });
}
