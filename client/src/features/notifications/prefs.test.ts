import { beforeEach, describe, expect, it, vi } from "vitest";

const http = vi.hoisted(() => vi.fn());
vi.mock("@/api/http", () => ({ http }));

import { useNotificationPrefs } from "./prefs";

const prefs = useNotificationPrefs.getState;

beforeEach(() => {
  http.mockReset();
  prefs().reset();
});

describe("notification preferences", () => {
  it("loads once and reuses the answer", async () => {
    http.mockResolvedValue({ messages: false, incoming_calls: true, friend_requests: true });
    await prefs().load();
    await prefs().load();
    expect(http).toHaveBeenCalledOnce();
    expect(prefs().server?.messages).toBe(false);
  });

  it("falls back to defaults on failure and retries next time", async () => {
    http.mockRejectedValueOnce(new Error("offline"));
    expect((await prefs().load()).messages).toBe(true);
    expect(prefs().server).toBeNull();
    http.mockResolvedValue({ messages: false, incoming_calls: true, friend_requests: true });
    expect((await prefs().load()).messages).toBe(false);
  });

  it("rolls back an update the server rejects", async () => {
    http.mockResolvedValueOnce({ messages: true, incoming_calls: true, friend_requests: true });
    await prefs().load();
    http.mockRejectedValueOnce(new Error("nope"));
    await prefs().update({ messages: false });
    expect(prefs().server?.messages).toBe(true);
    expect(prefs().error).toBe("nope");
  });

  it("caches conversation mutes and applies local changes at once", async () => {
    http.mockResolvedValueOnce({ muted: false });
    expect(await prefs().isMuted(5n)).toBe(false);
    expect(await prefs().isMuted(5n)).toBe(false);
    expect(http).toHaveBeenCalledOnce();
    http.mockResolvedValueOnce(undefined);
    await prefs().setMuted(5n, true);
    expect(http).toHaveBeenLastCalledWith("/me/settings/notifications/conversations/5", {
      method: "PUT",
      body: { muted: true },
    });
    expect(await prefs().isMuted(5n)).toBe(true);
  });

  it("restores the mute when saving fails", async () => {
    http.mockRejectedValueOnce(new Error("offline"));
    await prefs().setMuted(5n, true);
    expect(prefs().muted["5"]).toBeUndefined();
  });
});
