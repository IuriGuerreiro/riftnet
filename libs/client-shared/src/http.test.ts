import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StateStorage } from "zustand/middleware";

import type { Session } from "./api-types";
import { createAuthStore } from "./auth-store";
import { ApiError, createHttp } from "./http";

function memoryStorage(): StateStorage {
  const data = new Map<string, string>();
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

const session = (access: string, refresh: string, expiresIn = 900): Session => ({
  access_token: access,
  access_expires_at: Math.floor(Date.now() / 1000) + expiresIn,
  refresh_token: refresh,
  user: { id: "1", username: "ana", display_name: null },
});

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function setup() {
  const storage = memoryStorage();
  const auth = createAuthStore(() => storage);
  const { http } = createHttp({ baseUrl: "http://api", auth });
  return { auth, http };
}

describe("createHttp", () => {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => vi.stubGlobal("fetch", fetchMock));
  afterEach(() => {
    fetchMock.mockReset();
    vi.unstubAllGlobals();
  });

  it("sends the bearer token and parses JSON", async () => {
    const { auth, http } = setup();
    auth.getState().setSession(session("a1", "r1"));
    fetchMock.mockResolvedValueOnce(json(200, { ok: true }));

    await expect(http("/me")).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledWith(
      "http://api/me",
      expect.objectContaining({ headers: { Authorization: "Bearer a1" } }),
    );
  });

  it("refreshes once on 401 and retries with the new token", async () => {
    const { auth, http } = setup();
    auth.getState().setSession(session("a1", "r1"));
    fetchMock
      .mockResolvedValueOnce(json(401, { code: "unauthorized", message: "no" }))
      .mockResolvedValueOnce(json(200, session("a2", "r2")))
      .mockResolvedValueOnce(json(200, { ok: true }));

    await expect(http("/me")).resolves.toEqual({ ok: true });
    expect(auth.getState().refreshToken).toBe("r2");
    expect(fetchMock).toHaveBeenLastCalledWith(
      "http://api/me",
      expect.objectContaining({ headers: { Authorization: "Bearer a2" } }),
    );
  });

  it("clears the session when the refresh token is rejected", async () => {
    const { auth, http } = setup();
    auth.getState().setSession(session("a1", "r1"));
    fetchMock
      .mockResolvedValueOnce(json(401, { code: "unauthorized", message: "no" }))
      .mockResolvedValueOnce(json(401, { code: "invalid_refresh", message: "no" }));

    await expect(http("/me")).rejects.toBeInstanceOf(ApiError);
    expect(auth.getState().refreshToken).toBeNull();
  });

  it("throws ApiError with the server's code", async () => {
    const { http } = setup();
    fetchMock.mockResolvedValueOnce(
      json(401, { code: "invalid_credentials", message: "unauthorized" }),
    );

    await expect(http("/auth/login", { method: "POST", auth: false })).rejects.toMatchObject({
      status: 401,
      code: "invalid_credentials",
    });
  });

  it("refreshes once when several requests start with an expiring token", async () => {
    const { auth, http } = setup();
    auth.getState().setSession(session("a1", "r1", 5));
    fetchMock.mockImplementation((url) =>
      Promise.resolve(
        url === "http://api/auth/refresh"
          ? json(200, session("a2", "r2"))
          : json(200, { ok: true }),
      ),
    );

    await Promise.all([http("/a"), http("/b"), http("/c")]);
    const refreshes = fetchMock.mock.calls.filter(([url]) => url === "http://api/auth/refresh");
    expect(refreshes).toHaveLength(1);
  });

  it("stays logged out when the user logs out during a refresh", async () => {
    const { auth, http } = setup();
    auth.getState().setSession(session("a1", "r1", 5));
    fetchMock.mockImplementationOnce(() => {
      auth.getState().clear();
      return Promise.resolve(json(200, session("a2", "r2")));
    });
    fetchMock.mockResolvedValue(json(401, { code: "unauthorized", message: "no" }));

    await expect(http("/me")).rejects.toBeInstanceOf(ApiError);
    expect(auth.getState().refreshToken).toBeNull();
  });

  it("keeps the session when the server can't be reached", async () => {
    const { auth, http } = setup();
    auth.getState().setSession(session("a1", "r1", 5));
    fetchMock.mockRejectedValue(new TypeError("Network request failed"));

    await expect(http("/me")).rejects.toBeInstanceOf(TypeError);
    expect(auth.getState().refreshToken).toBe("r1");
  });
});

describe("createAuthStore", () => {
  it("restores the session from storage", () => {
    const storage = memoryStorage();
    createAuthStore(() => storage)
      .getState()
      .setSession(session("a1", "r1"));

    expect(createAuthStore(() => storage).getState()).toMatchObject({
      accessToken: "a1",
      refreshToken: "r1",
      user: { username: "ana" },
    });
  });
});
