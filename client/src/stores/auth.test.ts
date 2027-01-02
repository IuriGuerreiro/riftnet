import { createHttp } from "@riftnet/client-shared/http";
import { afterEach, expect, it, vi } from "vitest";

const session = {
  access_token: "access",
  refresh_token: "refresh",
  access_expires_at: 1,
  user: { id: "1", username: "test", display_name: null },
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

it("removes legacy snapshots, preserves PKCE and starts signed out on reload", async () => {
  const localStorage = { removeItem: vi.fn(), setItem: vi.fn() };
  const sessionStorage = { removeItem: vi.fn(), setItem: vi.fn() };
  vi.stubGlobal("window", { localStorage, sessionStorage });
  const { useAuth } = await import("./auth");
  useAuth.getState().setSession(session);
  await useAuth.persist.rehydrate();
  expect(useAuth.getState().refreshToken).toBe("refresh");
  for (const storage of [localStorage, sessionStorage]) {
    expect(storage.removeItem.mock.calls).toEqual([["auth"]]);
    expect(storage.setItem).not.toHaveBeenCalled();
  }
  vi.resetModules();
  expect((await import("./auth")).useAuth.getState().refreshToken).toBeNull();
});

it("loads desktop once and keeps rotated tokens in memory when saving fails", async () => {
  const vault = {
    load: vi.fn(() => session),
    save: vi.fn(() => {
      throw new Error("offline");
    }),
  };
  vi.stubGlobal("window", { riftnet: { session: vault } });
  const { useAuth } = await import("./auth");
  const { freshAccessToken } = createHttp({ auth: useAuth, baseUrl: "https://api" });
  const rotated = { ...session, access_token: "new", refresh_token: "next" };
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.resolve(Response.json(rotated))),
  );
  expect(await freshAccessToken()).toBe("new");
  expect(vault.save).toHaveBeenCalledWith(rotated);
  await useAuth.persist.rehydrate();
  expect(useAuth.getState().refreshToken).toBe("next");
  useAuth.getState().clear();
  expect(vault.save).toHaveBeenLastCalledWith(null);
  await useAuth.persist.rehydrate();
  expect(useAuth.getState().refreshToken).toBeNull();
  expect(vault.load).toHaveBeenCalledTimes(1);
});

it("ignores a stale refresh rejection after another login", async () => {
  vi.stubGlobal("window", {});
  const { useAuth } = await import("./auth");
  useAuth.getState().setSession(session);
  const { freshAccessToken } = createHttp({ auth: useAuth, baseUrl: "https://api" });
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      useAuth.getState().setSession({ ...session, refresh_token: "replacement" });
      return Promise.resolve(Response.json({ code: "unauthorized" }, { status: 401 }));
    }),
  );
  await freshAccessToken();
  expect(useAuth.getState().refreshToken).toBe("replacement");
});
