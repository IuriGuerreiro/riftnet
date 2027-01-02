import { afterEach, expect, it, vi } from "vitest";

const session = {
  access_token: "access",
  access_expires_at: 4_000_000_000,
  user: { id: "1", username: "test", display_name: null },
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

async function setup(pathname = "/") {
  const values = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  };
  const location = {
    pathname,
    hostname: "localhost",
    origin: "http://localhost:7104",
    reload: vi.fn(),
  };
  const win = Object.assign(new EventTarget(), { location, localStorage });
  const fetch = vi.fn<typeof globalThis.fetch>();
  const request = vi.fn((_name: string, fn: () => Promise<unknown>) => fn());
  vi.stubGlobal("window", win);
  vi.stubGlobal("localStorage", localStorage);
  vi.stubGlobal("navigator", { locks: { request } });
  vi.stubGlobal("fetch", fetch);
  const api = await import("./http");
  const { useAuth } = await import("../stores/auth");
  return { api, useAuth, fetch, values, location, win, request };
}

it("restores with a cookie and sends only a bearer on ordinary web requests", async () => {
  const { api, useAuth, fetch, values, request } = await setup();
  fetch.mockResolvedValueOnce(Response.json({ ...session, refresh_token: "unexpected" }));
  await api.restoreSession();
  expect(fetch).toHaveBeenCalledWith(
    "http://localhost:7100/auth/refresh",
    expect.objectContaining({
      method: "POST",
      body: "{}",
      credentials: "include",
      headers: { "X-RiftNet-Session": "cookie", "Content-Type": "application/json" },
    }),
  );
  expect(request).toHaveBeenCalledWith("auth-refresh", expect.any(Function));
  expect(useAuth.getState()).toMatchObject({ accessToken: "access", refreshToken: null });
  fetch.mockResolvedValueOnce(Response.json({}));
  await api.http("/me");
  expect(fetch.mock.calls[1]?.[1]).toMatchObject({
    credentials: "omit",
    headers: { Authorization: "Bearer access" },
  });
  expect(values.size).toBe(0);
});

it.each([
  "/auth/login",
  "/auth/register",
  "/auth/oauth/exchange",
  "/auth/oauth/google/token",
] as const)("uses cookies for %s and bearer plus cookie for logout", async (path) => {
  const { api, useAuth, fetch, values } = await setup("/auth/callback");
  await api.restoreSession();
  expect(fetch).not.toHaveBeenCalled();
  fetch
    .mockResolvedValueOnce(Response.json(session))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  await api.login(path, {});
  expect(fetch.mock.calls[0]?.[1]).toMatchObject({
    credentials: "include",
    headers: { "X-RiftNet-Session": "cookie" },
  });
  expect([...values.values()].join()).not.toContain("access");
  await api.logout();
  expect(fetch.mock.calls[1]?.[1]).toMatchObject({
    credentials: "include",
    headers: { "X-RiftNet-Session": "cookie", Authorization: "Bearer access" },
  });
  expect(useAuth.getState().user).toBeNull();
  expect([...values.values()]).toEqual(["out"]);
});

it("distinguishes an unavailable API from a missing session", async () => {
  const { api, useAuth, fetch } = await setup();
  fetch
    .mockResolvedValueOnce(Response.json({}, { status: 503 }))
    .mockResolvedValueOnce(Response.json({}, { status: 401 }));
  await expect(api.restoreSession()).rejects.toMatchObject({ status: 503 });
  await expect(api.restoreSession()).resolves.toBeUndefined();
  expect(useAuth.getState().user).toBeNull();
});

it("coalesces expiring requests and ignores a rotation after revocation", async () => {
  const { api, useAuth, fetch } = await setup();
  useAuth.getState().setSession({ ...session, access_expires_at: 1 });
  fetch.mockImplementationOnce(() => {
    useAuth.getState().clear();
    return Promise.resolve(Response.json({ ...session, access_token: "new" }));
  });
  expect(await Promise.all([api.freshAccessToken(), api.freshAccessToken()])).toEqual([null, null]);
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("never retries a mutation under another account", async () => {
  const { api, useAuth, fetch, location } = await setup();
  useAuth.getState().setSession(session);
  fetch
    .mockResolvedValueOnce(Response.json({}, { status: 401 }))
    .mockResolvedValueOnce(Response.json({ ...session, user: { ...session.user, id: "2" } }));
  await expect(api.http("/me", { method: "PATCH" })).rejects.toMatchObject({ status: 401 });
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(location.reload).toHaveBeenCalled();
  expect(useAuth.getState().user).toBeNull();
});

it("drops the old tab's state when another tab signs in", async () => {
  const { api, useAuth, fetch, location, values, win } = await setup();
  fetch.mockResolvedValueOnce(Response.json(session));
  await api.restoreSession();
  values.set("riftnet.session.change", "another-login");
  win.dispatchEvent(Object.assign(new Event("storage"), { key: "riftnet.session.change" }));
  expect(location.reload).toHaveBeenCalledOnce();
  expect(useAuth.getState().user).toBeNull();
});
