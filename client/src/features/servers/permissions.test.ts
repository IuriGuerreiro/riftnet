import { describe, expect, it } from "vitest";

import type { ServerRole } from "../../api/server-roles";
import type { ServerMember, ServerSummary } from "../../api/servers";
import { canGive, memberColor, outranks } from "./permissions";
import { settingsTabs } from "./settingsTabs";

const role = (id: string, position: number, extra: Partial<ServerRole> = {}): ServerRole => ({
  id,
  kind: "custom",
  name: id,
  color: 0,
  permissions: [],
  position,
  ...extra,
});
const roles = [
  role("admin", 1000, { kind: "admin", permissions: ["ban", "kick"] }),
  role("lead", 2, { color: 0x00ff00, permissions: ["manage_roles"] }),
  role("banner", 1, { color: 0x0000ff, permissions: ["ban"] }),
  role("server", 0, { kind: "everyone" }),
];
const server = (extra: Partial<ServerSummary>): ServerSummary => ({
  id: "server",
  name: "Server",
  is_owner: false,
  permissions: ["manage_roles"],
  rank: 2,
  ...extra,
});
const member = (...role_ids: string[]): ServerMember => ({
  id: "m",
  name: "M",
  is_owner: false,
  role_ids,
});

describe("server permissions", () => {
  it("limits appearance to server managers", () => {
    const tabs = (s: ServerSummary) => settingsTabs(s).map(([name]) => name);
    expect(tabs(server({}))).not.toContain("Appearance");
    expect(tabs(server({ permissions: ["manage_server"] }))).toEqual(["Overview", "Appearance"]);
  });
  it("only lets higher ranks manage a member", () => {
    expect(outranks(server({}), member("banner"), roles)).toBe(true);
    expect(outranks(server({}), member("lead"), roles)).toBe(false);
    expect(outranks(server({}), { ...member(), is_owner: true }, roles)).toBe(false);
    expect(outranks(server({ rank: 0 }), member(), roles)).toBe(false);
    expect(outranks(server({}), member("admin"), undefined)).toBe(false);
  });

  it("hides roles the viewer can't give out", () => {
    const givable = (viewer: ServerSummary) =>
      roles.filter((item) => canGive(viewer, item)).map((item) => item.id);
    expect(givable(server({}))).toEqual([]);
    expect(givable(server({ permissions: ["manage_roles", "ban"] }))).toEqual(["banner"]);
    expect(givable(server({ rank: 9999, permissions: ["manage_roles", "ban", "kick"] }))).toEqual([
      "admin",
      "lead",
      "banner",
    ]);
  });

  it("colors a name with the highest colored role", () => {
    expect(memberColor(member("banner", "lead"), roles)).toBe("#00ff00");
    expect(memberColor(member("admin", "banner"), roles)).toBe("#0000ff");
    expect(memberColor(member("admin"), roles)).toBeUndefined();
  });
});
