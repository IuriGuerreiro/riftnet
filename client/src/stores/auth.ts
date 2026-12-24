import { type AuthState, createAuthStore } from "@riftnet/client-shared/auth-store";
import { useStore } from "zustand";

const store = createAuthStore(() => localStorage);

export const useAuth = Object.assign(
  <T>(selector: (state: AuthState) => T): T => useStore(store, selector),
  store,
);

window.addEventListener("storage", (e) => {
  if (e.key === "auth") void useAuth.persist.rehydrate();
});
