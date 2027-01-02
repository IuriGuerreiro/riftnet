import type { Session, User } from "@riftnet/client-shared/api-types";
import type { Credentials } from "@riftnet/client-shared/schemas/auth";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { DEVICE } from "../config";
import { http, useAuth } from "./session";

export function useCredentials(mode: "login" | "register") {
  return useMutation({
    mutationFn: (c: Credentials) =>
      http<Session>(`/auth/${mode}`, {
        method: "POST",
        auth: false,
        body: { ...c, device: DEVICE },
      }),
    onSuccess: (s) => useAuth.getState().setSession(s),
  });
}

export function useForgotPassword() {
  return useMutation({
    mutationFn: (email: string) =>
      http<undefined>("/auth/password/forgot", { method: "POST", auth: false, body: { email } }),
  });
}

export function useResetPassword() {
  return useMutation({
    mutationFn: (v: { email: string; code: string; next: string }) =>
      http<undefined>("/auth/password/reset", {
        method: "POST",
        auth: false,
        body: { email: v.email, code: v.code, new_password: v.next },
      }),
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

export function useSyncMe() {
  const userId = useAuth((s) => s.user?.id);
  useQuery({
    queryKey: ["me", userId],
    enabled: userId !== undefined,
    queryFn: async () => {
      const me = await http<User>("/me");
      if (useAuth.getState().user?.id === me.id) useAuth.getState().setUser(me);
      return me;
    },
  });
}

export interface Me {
  id: string;
  name: string;
  username: string;
}

export function useMe(): Me {
  const user = useAuth((s) => s.user);
  const username = user?.username ?? "";
  return { id: user?.id ?? "", name: user?.display_name ?? username, username };
}
