import { ApiError, createHttp } from "@riftnet/client-shared/http";

import { platform } from "../platform";
import { useAuth } from "../stores/auth";
import type { BrowserSession, Session } from "./types";

export { ApiError };

function withRefreshLock<T>(fn: () => Promise<T>): Promise<T> {
  if (!("locks" in navigator)) return fn();
  return navigator.locks.request("auth-refresh", fn);
}

const web = platform.kind === "web";
const changeKey = "riftnet.session.change";
function readChange() {
  try {
    return localStorage.getItem(changeKey);
  } catch {
    return null;
  }
}
let change = web ? readChange() : null;

function publish(signedIn: boolean) {
  try {
    const marker = signedIn ? crypto.randomUUID() : "out";
    localStorage.setItem(changeKey, marker);
    change = marker;
  } catch {
    // WARN: Storage may be blocked. Refresh still checks the returned account.
  }
}

function current() {
  if (change === readChange()) return true;
  useAuth.getState().clear();
  window.location.reload();
  return false;
}

export const { http, freshAccessToken } = createHttp({
  baseUrl: platform.httpUrl,
  auth: useAuth,
  withLock: withRefreshLock,
  cookieRefresh: web ? () => refresh(false) : undefined,
});

function accept({ access_token, access_expires_at, user }: BrowserSession) {
  if (!access_token || !Number.isFinite(access_expires_at) || !user.id)
    throw new Error("Invalid session");
  useAuth.getState().setSession({ access_token, access_expires_at, user });
}

let pending: Promise<boolean> | undefined;
function refresh(restore: boolean): Promise<boolean> {
  const { accessToken, user } = useAuth.getState();
  if (!restore && !accessToken) return Promise.resolve(false);
  pending ??= withRefreshLock(async () => {
    const unchanged = () => current() && accessToken === useAuth.getState().accessToken;
    if (!unchanged() || change === "out") return false;
    try {
      const session = await http<BrowserSession>("/auth/refresh", {
        method: "POST",
        auth: false,
        body: {},
        signal: AbortSignal.timeout(15000),
      });
      if (!unchanged()) return false;
      if (user && session.user.id !== user.id) {
        useAuth.getState().clear();
        window.location.reload();
        return false;
      }
      accept(session);
      return true;
    } catch (error) {
      if (!unchanged()) return false;
      if (error instanceof ApiError && error.status === 401) {
        useAuth.getState().clear();
        if (accessToken) publish(false);
      } else if (restore) throw error;
      return false;
    }
  }).finally(() => {
    pending = undefined;
  });
  return pending;
}

export async function restoreSession() {
  if (!web) return;
  window.addEventListener("storage", (event) => {
    if (event.key === changeKey || event.key === null) current();
  });
  window.addEventListener("pageshow", current);
  if (window.location.pathname !== "/auth/callback") await refresh(true);
}

export async function login(
  path: "/auth/login" | "/auth/register" | "/auth/oauth/exchange" | "/auth/oauth/google/token",
  body: unknown,
) {
  const options = { method: "POST", auth: false, body } as const;
  if (!web) {
    const session = await http<Session>(path, options);
    useAuth.getState().setSession(session);
    return session;
  }
  return withRefreshLock(async () => {
    if (!current()) throw new Error("Session changed");
    const session = await http<BrowserSession>(path, options);
    accept(session);
    publish(true);
    return session;
  });
}

export async function logout() {
  if (!web) {
    try {
      await http("/auth/logout", { method: "POST" });
    } finally {
      useAuth.getState().clear();
    }
    return;
  }
  const userId = useAuth.getState().user?.id;
  await freshAccessToken();
  await withRefreshLock(async () => {
    const { accessToken, user } = useAuth.getState();
    if (!current() || !accessToken || user?.id !== userId) return;
    try {
      await http("/auth/logout", {
        method: "POST",
        auth: false,
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(15000),
      });
    } finally {
      if (current()) {
        useAuth.getState().clear();
        publish(false);
      }
    }
  });
}
