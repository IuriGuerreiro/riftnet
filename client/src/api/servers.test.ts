import { describe, expect, it, vi } from "vitest";

vi.mock("../platform", () => ({
  platform: { httpUrl: "http://localhost", wsUrl: "ws://localhost" },
}));
vi.mock("../stores/auth", () => ({ useAuth: {} }));

const http = vi.fn();
vi.mock("./http", () => ({
  http: (...args: unknown[]) => http(...args) as Promise<unknown>,
}));

const { channelIsPrivate, createServer, listServerChannels, listServers } =
  await import("./servers");

describe("server payloads from older APIs", () => {
  it("accepts a create-server channel that only has id and name", async () => {
    http.mockResolvedValueOnce({
      server: { id: "1", name: "Night Shift" },
      default_channel: { id: "2", name: "general" },
    });

    await expect(createServer("Night Shift")).resolves.toEqual({
      server: { id: "1", name: "Night Shift" },
      default_channel: { id: "2", name: "general" },
    });
  });

  it("accepts a channel list that only has id and name", async () => {
    http.mockResolvedValueOnce([{ id: "2", name: "general" }]);

    await expect(listServerChannels("1")).resolves.toEqual([{ id: "2", name: "general" }]);
  });

  it("fills owner permissions when the server list omits them", async () => {
    http.mockResolvedValueOnce([{ id: "1", name: "Night Shift", is_owner: true }]);

    await expect(listServers()).resolves.toEqual([
      {
        id: "1",
        name: "Night Shift",
        is_owner: true,
        permissions: ["manage_server", "manage_roles", "manage_channels", "invite", "kick", "ban"],
        rank: Number.MAX_SAFE_INTEGER,
      },
    ]);
  });

  it("treats a channel with no role list as public", () => {
    expect(channelIsPrivate({ id: "2", name: "general" }, "1")).toBe(false);
    expect(channelIsPrivate({ id: "2", name: "staff", view_role_ids: [] }, "1")).toBe(true);
  });
});
