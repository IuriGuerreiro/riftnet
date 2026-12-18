import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { platform } from "../platform";
import type { Credentials } from "../schemas/auth";
import { useAuth } from "../stores/auth";
import { http } from "./http";
import type { Session, User } from "./types";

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

export interface DeviceSession {
  id: string;
  name: string;
  platform: string;
  created_at: number;
  last_seen_at: number;
  current: boolean;
}

const sessionsKey = ["auth", "sessions"] as const;
const accountKey = ["auth", "account"] as const;

export interface Account {
  email: string | null;
  email_verified: boolean;
  has_password: boolean;
}

export function useAccount() {
  return useQuery({ queryKey: accountKey, queryFn: () => http<Account>("/auth/account") });
}

export function useSendVerification() {
  return useMutation({
    mutationFn: () => http<undefined>("/auth/email/verify/send", { method: "POST" }),
  });
}

export function useVerifyEmail() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (code: string) =>
      http<undefined>("/auth/email/verify", { method: "POST", body: { code } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: accountKey }),
  });
}

export function useSendEmailChange() {
  return useMutation({
    mutationFn: ({ email, password }: { email: string; password: string }) =>
      http<undefined>("/auth/email/change/send", {
        method: "POST",
        body: { email, current_password: password },
      }),
  });
}

export function useChangeEmail() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { email: string; code: string }) =>
      http<undefined>("/auth/email/change", { method: "POST", body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: accountKey }),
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

export function useSessions() {
  return useQuery({
    queryKey: sessionsKey,
    queryFn: () => http<DeviceSession[]>("/auth/sessions"),
  });
}

export function useRevokeSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => http<undefined>(`/auth/sessions/${id}`, { method: "DELETE" }),
    onSettled: () => qc.invalidateQueries({ queryKey: sessionsKey }),
  });
}

export function useRevokeOtherSessions() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => http<{ revoked: number }>("/auth/sessions", { method: "DELETE" }),
    onSettled: () => qc.invalidateQueries({ queryKey: sessionsKey }),
  });
}

export function useChangePassword() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { current: string; next: string }) =>
      http<undefined>("/auth/password", {
        method: "POST",
        body: { current_password: v.current, new_password: v.next },
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: sessionsKey }),
  });
}

export function useSetUsername() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (username: string) =>
      http<User>("/me/username", { method: "PUT", body: { username } }),
    onSuccess: (me) => {
      useAuth.getState().setUser(me);
      qc.setQueryData(["me"], me);
    },
  });
}
