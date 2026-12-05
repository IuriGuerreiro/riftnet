import { createAuthStore } from "@adept/client-core/auth-store";

export const useAuth = createAuthStore(localStorage);

window.addEventListener("storage", (e) => {
  if (e.key === "auth") void useAuth.persist.rehydrate();
});
