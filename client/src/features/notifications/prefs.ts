import { z } from "zod";
import { create } from "zustand";

import { http } from "@/api/http";

import {
  DEFAULT_LOCAL_PREFS,
  DEFAULT_SERVER_PREFS,
  type LocalPrefs,
  localPrefs,
  type ServerPrefs,
  serverPrefs,
} from "./policy";

const LOCAL_KEY = "riftnet.notifications";
const PATH = "/me/settings/notifications";
// WARN: mutes change on other devices without a push, so cached answers must expire.
const MUTE_TTL_MS = 60_000;

const muteReply = z.object({ muted: z.boolean() });

function readLocal(): LocalPrefs {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    return raw ? localPrefs.parse(JSON.parse(raw)) : DEFAULT_LOCAL_PREFS;
  } catch {
    return DEFAULT_LOCAL_PREFS;
  }
}

function writeLocal(prefs: LocalPrefs): boolean {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(prefs));
    return true;
  } catch {
    return false;
  }
}

interface PrefsState {
  server: ServerPrefs | null;
  error: string | null;
  local: LocalPrefs;
  muted: Record<string, { muted: boolean; at: number }>;
  load: () => Promise<ServerPrefs>;
  update: (changes: Partial<ServerPrefs>) => Promise<void>;
  setLocal: (changes: Partial<LocalPrefs>) => void;
  isMuted: (conversationId: bigint) => Promise<boolean>;
  setMuted: (conversationId: bigint, muted: boolean) => Promise<void>;
  reset: () => void;
}

let loading: Promise<ServerPrefs> | null = null;

export const useNotificationPrefs = create<PrefsState>()((set, get) => ({
  server: null,
  error: null,
  local: readLocal(),
  muted: {},

  load: () => {
    const cached = get().server;
    if (cached) return Promise.resolve(cached);
    loading ??= http<unknown>(PATH)
      .then((raw) => {
        const server = serverPrefs.parse(raw);
        set({ server, error: null });
        return server;
      })
      .catch((e: unknown) => {
        set({ error: e instanceof Error ? e.message : String(e) });
        // WARN: fall back to defaults only for this event; the next event retries the load.
        return DEFAULT_SERVER_PREFS;
      })
      .finally(() => {
        loading = null;
      });
    return loading;
  },

  update: async (changes) => {
    const before = get().server ?? DEFAULT_SERVER_PREFS;
    set({ server: { ...before, ...changes }, error: null });
    try {
      const server = serverPrefs.parse(
        await http<unknown>(PATH, { method: "PATCH", body: changes }),
      );
      set({ server });
    } catch (e) {
      set({ server: before, error: e instanceof Error ? e.message : String(e) });
    }
  },

  setLocal: (changes) => {
    const local = { ...get().local, ...changes };
    writeLocal(local);
    set({ local });
  },

  isMuted: async (conversationId) => {
    const id = conversationId.toString();
    const hit = get().muted[id];
    if (hit && Date.now() - hit.at < MUTE_TTL_MS) return hit.muted;
    try {
      const { muted } = muteReply.parse(await http<unknown>(`${PATH}/conversations/${id}`));
      set((s) => ({ muted: { ...s.muted, [id]: { muted, at: Date.now() } } }));
      return muted;
    } catch {
      return hit?.muted ?? false;
    }
  },

  setMuted: async (conversationId, muted) => {
    const id = conversationId.toString();
    const before = get().muted[id];
    set((s) => ({ muted: { ...s.muted, [id]: { muted, at: Date.now() } } }));
    try {
      await http<unknown>(`${PATH}/conversations/${id}`, { method: "PUT", body: { muted } });
    } catch (e) {
      set((s) => {
        const rest = Object.fromEntries(Object.entries(s.muted).filter(([k]) => k !== id));
        return {
          muted: before ? { ...rest, [id]: before } : rest,
          error: e instanceof Error ? e.message : String(e),
        };
      });
    }
  },

  reset: () => {
    loading = null;
    set({ server: null, error: null, muted: {} });
  },
}));
