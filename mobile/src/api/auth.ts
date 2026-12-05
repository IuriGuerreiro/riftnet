import type { Session, User } from "@adept/client-core/api-types";
import { createAuthStore } from "@adept/client-core/auth-store";
import { createHttp } from "@adept/client-core/http";
import type { Credentials } from "@adept/client-core/schemas/auth";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { platform } from "../platform";
import { mmkvStateStorage } from "../storage";

export const useAuth = createAuthStore(mmkvStateStorage);

export const { http } = createHttp({ baseUrl: platform.httpUrl, auth: useAuth });

const device = () => ({ name: platform.deviceName, platform: platform.kind });

export function useLogin() {
  return useMutation({
    mutationFn: (c: Credentials) =>
      http<Session>("/auth/login", {
        method: "POST",
        auth: false,
        body: { ...c, device: device() },
      }),
    onSuccess: (s) => useAuth.getState().setSession(s),
  });
}

export function useRegister() {
  return useMutation({
    mutationFn: (c: Credentials) =>
      http<Session>("/auth/register", {
        method: "POST",
        auth: false,
        body: { ...c, device: device() },
      }),
    onSuccess: (s) => useAuth.getState().setSession(s),
  });
}

export function useSetUsername() {
  return useMutation({
    mutationFn: (username: string) =>
      http<User>("/me/username", { method: "PUT", body: { username } }),
    onSuccess: (me) => useAuth.getState().setUser(me),
  });
}

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => http<undefined>("/auth/logout", { method: "POST" }),
    onSettled: () => {
      useAuth.getState().clear();
      qc.clear();
    },
  });
}
