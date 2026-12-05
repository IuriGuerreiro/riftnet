import { create } from "zustand";

import { http } from "../api/http";
import type { BlockedUser, ReportReason } from "../api/types";
import type { WsClient } from "../api/ws";
import type { BlockUpdated } from "../gen/v1/friends_pb";

export interface ReportTarget {
  userId: string;
  conversationId?: bigint;
  messageId?: bigint;
}

export interface ReportInput {
  reason: ReportReason;
  note: string;
  block: boolean;
}

interface SafetyStore {
  blocked: BlockedUser[];
  error: string | null;
  reporting: ReportTarget | null;
  attach: (ws: WsClient) => Promise<void>;
  block: (userId: string) => Promise<boolean>;
  unblock: (userId: string) => Promise<boolean>;
  report: (target: ReportTarget, input: ReportInput) => Promise<boolean>;
  openReport: (target: ReportTarget) => void;
  closeReport: () => void;
  reset: () => void;
}

let stopListening: (() => void) | undefined;

export const useSafety = create<SafetyStore>()((set, get) => {
  function upsert(entry: BlockedUser | null, userId: string) {
    const rest = get().blocked.filter((b) => b.user.id !== userId);
    set({ blocked: entry ? [entry, ...rest] : rest });
  }

  function onBlockUpdated(update: BlockUpdated) {
    if (!update.user) return;
    const user = {
      id: update.user.id.toString(),
      username: update.user.username,
      display_name: update.user.displayName || null,
    };
    upsert(update.blocked ? { user, since: new Date().toISOString() } : null, user.id);
  }

  async function run<T>(action: () => Promise<T>): Promise<T | undefined> {
    try {
      const result = await action();
      set({ error: null });
      return result;
    } catch (e) {
      set({ error: (e as Error).message });
    }
  }

  return {
    blocked: [],
    error: null,
    reporting: null,

    attach: async (ws) => {
      stopListening?.();
      stopListening = ws.addPushListener((payload) => {
        if (payload.case === "blockUpdated") onBlockUpdated(payload.value);
      });
      const blocked = await run(() => http<BlockedUser[]>("/blocks"));
      if (blocked) set({ blocked });
    },

    block: async (userId) => {
      const entry = await run(() => http<BlockedUser>(`/blocks/${userId}`, { method: "PUT" }));
      if (entry) upsert(entry, userId);
      return !!entry;
    },

    unblock: async (userId) => {
      const done = await run(() =>
        http<undefined>(`/blocks/${userId}`, { method: "DELETE" }).then(() => true),
      );
      if (done) upsert(null, userId);
      return !!done;
    },

    report: async (target, input) => {
      const done = await run(() =>
        http<undefined>("/reports", {
          method: "POST",
          body: {
            user_id: target.userId,
            conversation_id: target.conversationId?.toString(),
            message_id: target.messageId?.toString(),
            reason: input.reason,
            note: input.note,
            block: input.block,
          },
        }).then(() => true),
      );
      return !!done;
    },

    openReport: (reporting) => set({ reporting, error: null }),
    closeReport: () => set({ reporting: null }),

    reset: () => {
      stopListening?.();
      stopListening = undefined;
      set({ blocked: [], error: null, reporting: null });
    },
  };
});

export function useIsBlocked(userId: string | bigint | undefined): boolean {
  const id = userId?.toString();
  return useSafety((s) => !!id && s.blocked.some((b) => b.user.id === id));
}
