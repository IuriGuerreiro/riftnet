import type { ServerRole } from "../../api/server-roles";
import type { ServerMember, ServerPermission, ServerSummary } from "../../api/servers";

export const PERMISSIONS: { key: ServerPermission; label: string; hint: string }[] = [
  {
    key: "manage_server",
    label: "Manage server",
    hint: "Change the server name, icon and banner, and revoke invites",
  },
  {
    key: "manage_roles",
    label: "Manage roles",
    hint: "Create, edit and give out roles below their own",
  },
  {
    key: "manage_channels",
    label: "Manage channels",
    hint: "Create, edit and delete channels they can see",
  },
  { key: "invite", label: "Invite people", hint: "Create the server's invite link" },
  { key: "kick", label: "Kick members", hint: "Remove people, who can rejoin with an invite" },
  { key: "ban", label: "Ban members", hint: "Remove people and stop them from rejoining" },
];

export function can(server: ServerSummary | undefined, permission: ServerPermission) {
  return server?.permissions.includes(permission) ?? false;
}

export function heldRoles(member: ServerMember, roles: ServerRole[]) {
  return roles
    .filter((role) => member.role_ids.includes(role.id))
    .sort((a, b) => b.position - a.position);
}

export function outranks(
  server: ServerSummary | undefined,
  member: ServerMember,
  roles: ServerRole[] | undefined,
) {
  if (!server || !roles || member.is_owner) return false;
  return server.rank > (heldRoles(member, roles)[0]?.position ?? 0);
}

export function canGive(server: ServerSummary | undefined, role: ServerRole) {
  return (
    can(server, "manage_roles") &&
    role.kind !== "everyone" &&
    (server?.rank ?? 0) > role.position &&
    role.permissions.every((permission) => can(server, permission))
  );
}

export function hexColor(color: number) {
  return `#${color.toString(16).padStart(6, "0")}`;
}

export function memberLook(member: Pick<ServerMember, "nickname" | "name_color"> | undefined) {
  const color = member?.name_color ?? undefined;
  return {
    nickname: member?.nickname ?? undefined,
    nameColor: color === undefined ? undefined : hexColor(color),
  };
}

export function roleColor(role: Pick<ServerRole, "color"> | undefined) {
  return role?.color ? hexColor(role.color) : undefined;
}

export function memberColor(member: ServerMember, roles: ServerRole[]) {
  return roleColor(heldRoles(member, roles).find((role) => role.color !== 0));
}
