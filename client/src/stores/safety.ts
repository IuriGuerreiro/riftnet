import { create } from "zustand";

import { http } from "../api/http";
import type { User } from "../api/types";
import type { WsClient } from "../api/ws";

export interface ReportTarget {
  userId: string;
  conversationId?: bigint;
  messageId?: bigint;
}

interface SafetyStore {
  blocked: User[];
  reporting: ReportTarget | null;
  attach: (ws: WsClient) => Promise<void>;
  block: (userId: string) => Promise<void>;
  unblock: (userId: string) => Promise<void>;
  openReport: (target: ReportTarget) => void;
  closeReport: () => void;
  reset: () => void;
}

let stopListening: (() => void) | undefined;

export const useSafety = create<SafetyStore>()((set, get) => {
  function upsert(user: User | null, userId: string) {
    const rest = get().blocked.filter((b) => b.id !== userId);
    set({ blocked: user ? [user, ...rest] : rest });
  }
  const ignore = () => {};

  return {
    blocked: [],
    reporting: null,

    attach: async (ws) => {
      stopListening?.();
      stopListening = ws.addPushListener((payload) => {
        if (payload.case !== "blockUpdated" || !payload.value.user) return;
        const { user, blocked } = payload.value;
        const id = user.id.toString();
        const json = { id, username: user.username, display_name: user.displayName || null };
        upsert(blocked ? json : null, id);
      });
      await http<User[]>("/blocks").then((blocked) => set({ blocked }), ignore);
    },

    block: (userId) =>
      http<User>(`/blocks/${userId}`, { method: "PUT" }).then((u) => upsert(u, userId), ignore),

    unblock: (userId) =>
      http<undefined>(`/blocks/${userId}`, { method: "DELETE" }).then(
        () => upsert(null, userId),
        ignore,
      ),

    openReport: (reporting) => set({ reporting }),
    closeReport: () => set({ reporting: null }),

    reset: () => {
      stopListening?.();
      stopListening = undefined;
      set({ blocked: [], reporting: null });
    },
  };
});

export function useIsBlocked(userId: string | bigint | undefined): boolean {
  const id = userId?.toString();
  return useSafety((s) => !!id && s.blocked.some((b) => b.id === id));
}
