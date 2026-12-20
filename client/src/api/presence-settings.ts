import type { QueryClient } from "@tanstack/react-query";
import { z } from "zod";

import { PresenceStatus, usePresence } from "../stores/presence";

export const presenceSettings = z.object({
  presence: z.enum(["online", "idle", "do_not_disturb", "invisible"]),
});
export type PresenceSettingsValue = z.infer<typeof presenceSettings>;

export const presenceSettingsKey = (userId: string | undefined) => ["presence-settings", userId];

const STATUS: Record<PresenceSettingsValue["presence"], PresenceStatus> = {
  online: PresenceStatus.ONLINE,
  idle: PresenceStatus.IDLE,
  do_not_disturb: PresenceStatus.DO_NOT_DISTURB,
  invisible: PresenceStatus.OFFLINE,
};

// WARN: the server never sends your own status on connect, only on change. Seed it from your saved
export function seedOwnPresence(userId: string, settings: PresenceSettingsValue) {
  usePresence.setState((s) =>
    s.revisions[userId] !== undefined
      ? s
      : {
          statuses: { ...s.statuses, [userId]: STATUS[settings.presence] },
          revisions: { ...s.revisions, [userId]: 0n },
        },
  );
}

export function watchOwnPresence(queryClient: QueryClient, userId: string | undefined) {
  return usePresence.subscribe((state, previous) => {
    if (userId && state.revisions[userId] !== previous.revisions[userId]) {
      void queryClient.invalidateQueries({ queryKey: presenceSettingsKey(userId) });
    }
  });
}
