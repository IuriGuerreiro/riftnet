import { createAuthStore } from "@adept/app-shared/auth-store";

export const useAuth = createAuthStore(localStorage);

window.addEventListener("storage", (e) => {
  if (e.key === "auth") void useAuth.persist.rehydrate();
});
