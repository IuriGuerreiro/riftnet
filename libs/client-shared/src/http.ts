import type { ApiErrorBody, Session } from "./api-types";
import type { AuthStore } from "./auth-store";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export interface HttpOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  raw?: Blob;
  headers?: Record<string, string>;
  auth?: boolean;
  signal?: AbortSignal;
}

export interface HttpConfig {
  baseUrl: string;
  auth: AuthStore;
  cookieRefresh?: () => Promise<boolean>;
  withLock?: <T>(fn: () => Promise<T>) => Promise<T>;
}

export function createHttp({
  baseUrl,
  auth: useAuth,
  cookieRefresh,
  withLock = (fn) => fn(),
}: HttpConfig) {
  async function http<T>(path: string, opts: HttpOptions = {}): Promise<T> {
    const { auth = true } = opts;
    const userId = useAuth.getState().user?.id;
    function checkAccount() {
      if (auth && cookieRefresh && userId !== useAuth.getState().user?.id)
        throw new ApiError(401, "session_changed", "Session changed");
    }
    if (auth) await refreshIfExpiring();
    checkAccount();
    let res = await send(path, opts, auth);
    checkAccount();
    if (res.status === 401 && auth && (await refresh())) {
      checkAccount();
      res = await send(path, opts, auth);
      checkAccount();
    }
    return parse<T>(res);
  }

  function send(path: string, opts: HttpOptions, auth: boolean): Promise<Response> {
    const headers: Record<string, string> = { ...opts.headers };
    if (opts.body !== undefined) headers["Content-Type"] = "application/json";
    if (opts.raw !== undefined) headers["Content-Type"] = "application/octet-stream";
    const token = useAuth.getState().accessToken;
    if (auth && token) headers.Authorization = `Bearer ${token}`;

    const cookie =
      cookieRefresh &&
      opts.method === "POST" &&
      [
        "/auth/login",
        "/auth/register",
        "/auth/oauth/exchange",
        "/auth/oauth/google/token",
        "/auth/refresh",
        "/auth/logout",
      ].includes(path);
    if (cookie) headers["X-RiftNet-Session"] = "cookie";
    return fetch(baseUrl + path, {
      ...(cookieRefresh ? { credentials: cookie ? "include" : "omit" } : {}),
      method: opts.method ?? "GET",
      headers,
      signal: opts.signal,
      body: opts.raw ?? (opts.body === undefined ? undefined : JSON.stringify(opts.body)),
    });
  }

  async function freshAccessToken(): Promise<string | null> {
    await refreshIfExpiring();
    return useAuth.getState().accessToken;
  }

  async function refreshIfExpiring() {
    const { accessExpiresAt, refreshToken } = useAuth.getState();
    if (
      (refreshToken || cookieRefresh) &&
      accessExpiresAt &&
      accessExpiresAt - Date.now() / 1000 < 30
    ) {
      await refresh();
    }
  }

  let inFlight: Promise<boolean> | null = null;

  function refresh(): Promise<boolean> {
    if (cookieRefresh) return cookieRefresh();
    const startedWith = useAuth.getState().refreshToken;
    inFlight ??= withLock(() => doRefresh(startedWith)).finally(() => {
      inFlight = null;
    });
    return inFlight;
  }

  async function doRefresh(startedWith: string | null): Promise<boolean> {
    await useAuth.persist.rehydrate();
    const refreshToken = useAuth.getState().refreshToken;
    if (!refreshToken) return false;
    if (refreshToken !== startedWith) return true;

    try {
      const res = await send(
        "/auth/refresh",
        { method: "POST", body: { refresh_token: refreshToken } },
        false,
      );
      const session = await parse<Session>(res);
      // INVARIANT: if the session was cleared or replaced mid-refresh (e.g. a 4003 logout), drop this result.
      if (useAuth.getState().refreshToken !== refreshToken) return false;
      useAuth.getState().setSession(session);
      return true;
    } catch (err) {
      if (useAuth.getState().refreshToken !== refreshToken) return false;
      if (err instanceof ApiError && err.code === "refresh_superseded") {
        await useAuth.persist.rehydrate();
        return useAuth.getState().refreshToken !== refreshToken;
      }
      if (err instanceof ApiError && err.status === 401) useAuth.getState().clear();
      return false;
    }
  }

  return { http, freshAccessToken };
}

async function parse<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T;
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const err = data as ApiErrorBody | null;
    throw new ApiError(res.status, err?.code ?? "unknown", err?.message ?? res.statusText);
  }
  return data as T;
}
