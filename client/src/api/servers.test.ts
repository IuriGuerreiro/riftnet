import { describe, expect, it, vi } from "vitest";

vi.mock("../platform", () => ({
  platform: { httpUrl: "http://localhost", wsUrl: "ws://localhost" },
}));
vi.mock("../stores/auth", () => ({ useAuth: {} }));

const http = vi.fn();
vi.mock("./http", () => ({ http: (...args: unknown[]) => http(...args) }));

const { createServer, listServerChannels } = await import("./servers");

describe("server payloads from older APIs", () => {
  it("accepts a create-server channel that only has id and name", async () => {
    http.mockResolvedValueOnce({
      server: { id: "1", name: "Night Shift" },
      default_channel: { id: "2", name: "general" },
    });

    await expect(createServer("Night Shift")).resolves.toEqual({
      server: { id: "1", name: "Night Shift" },
      default_channel: {
        id: "2",
        name: "general",
        can_post: true,
        view_role_ids: [],
        post_role_ids: [],
      },
    });
  });

  it("accepts a channel list that only has id and name", async () => {
    http.mockResolvedValueOnce([{ id: "2", name: "general" }]);

    await expect(listServerChannels("1")).resolves.toEqual([
      {
        id: "2",
        name: "general",
        can_post: true,
        view_role_ids: [],
        post_role_ids: [],
      },
    ]);
  });
});
