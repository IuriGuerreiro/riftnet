import { Ban, type LucideIcon, Palette, Settings, ShieldCheck, Users } from "lucide-react";

import type { ServerSummary } from "../../api/servers";
import { can } from "./permissions";

export type SettingsTab = "Overview" | "Appearance" | "Roles" | "Members" | "Bans";

export function settingsTabs(server: ServerSummary | undefined): [SettingsTab, LucideIcon][] {
  const tabs: [SettingsTab, LucideIcon, boolean][] = [
    ["Overview", Settings, can(server, "manage_server")],
    ["Appearance", Palette, can(server, "manage_server")],
    ["Roles", ShieldCheck, can(server, "manage_roles")],
    ["Members", Users, can(server, "manage_roles") || can(server, "kick") || can(server, "ban")],
    ["Bans", Ban, can(server, "ban")],
  ];
  return tabs.filter(([, , allowed]) => allowed).map(([tab, icon]) => [tab, icon]);
}
