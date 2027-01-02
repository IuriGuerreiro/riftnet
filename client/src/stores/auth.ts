import { type AuthState, createAuthStore } from "@riftnet/client-shared/auth-store";
import { useStore } from "zustand";

import { isDesktop } from "../platform/desktop";

// SAFETY: Discard the old Zustand snapshot without parsing or importing credentials.
for (const key of ["localStorage", "sessionStorage"] as const) {
  try {
    window[key].removeItem("auth");
  } catch {
    continue;
  }
}

// INVARIANT: HTTP refresh calls persist.rehydrate(). Only the live store is authoritative.
const store = createAuthStore(() => ({
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
}));

const vault = isDesktop ? window.riftnet?.session : undefined;
if (vault) {
  try {
    const session = vault.load();
    if (session) store.getState().setSession(session);
  } catch {
    console.warn("Desktop session unavailable");
  }
  store.subscribe(({ accessToken, refreshToken, accessExpiresAt, user }, previous) => {
    if (
      accessToken === previous.accessToken &&
      refreshToken === previous.refreshToken &&
      accessExpiresAt === previous.accessExpiresAt &&
      user === previous.user
    )
      return;
    try {
      vault.save(
        accessToken && refreshToken && accessExpiresAt !== null && user
          ? {
              access_token: accessToken,
              refresh_token: refreshToken,
              access_expires_at: accessExpiresAt,
              user,
            }
          : null,
      );
    } catch {
      console.warn("Could not update the desktop session");
    }
  });
}

export const useAuth = Object.assign(
  <T>(selector: (state: AuthState) => T): T => useStore(store, selector),
  store,
);
