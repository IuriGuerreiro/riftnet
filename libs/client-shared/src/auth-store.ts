import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";
import { createStore } from "zustand/vanilla";

import type { BrowserSession, Session, User } from "./api-types";

export interface AuthState {
  accessToken: string | null;
  accessExpiresAt: number | null;
  refreshToken: string | null;
  user: User | null;
  setSession: (s: Session | BrowserSession) => void;
  setUser: (u: User) => void;
  clear: () => void;
}

export function createAuthStore(getStorage: () => StateStorage) {
  return createStore<AuthState>()(
    persist(
      (set) => ({
        accessToken: null,
        accessExpiresAt: null,
        refreshToken: null,
        user: null,
        setSession: (s) =>
          set({
            accessToken: s.access_token,
            accessExpiresAt: s.access_expires_at,
            refreshToken: "refresh_token" in s ? s.refresh_token : null,
            user: s.user,
          }),
        setUser: (user) => set({ user }),
        clear: () =>
          set({ accessToken: null, accessExpiresAt: null, refreshToken: null, user: null }),
      }),
      { name: "auth", storage: createJSONStorage(getStorage) },
    ),
  );
}

export type AuthStore = ReturnType<typeof createAuthStore>;
