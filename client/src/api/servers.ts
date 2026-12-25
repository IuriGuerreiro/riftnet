import { useInfiniteQuery } from "@tanstack/react-query";
import { z } from "zod";

import { useAuth } from "../stores/auth";
import { http } from "./http";

const namedResource = z.object({ id: z.string(), name: z.string() });
export const permissionList = z.array(
  z.enum(["manage_server", "manage_roles", "manage_channels", "invite", "kick", "ban"]),
);
export type ServerPermission = z.infer<typeof permissionList>[number];

const serverSummary = namedResource.extend({
  is_owner: z.boolean(),
  permissions: permissionList,
  rank: z.number(),
});
export type ServerSummary = z.infer<typeof serverSummary>;

const serverChannel = namedResource.extend({
  can_post: z.boolean().default(true),
  view_role_ids: z.array(z.string()).default([]),
  post_role_ids: z.array(z.string()).default([]),
});
export type ServerChannel = z.infer<typeof serverChannel>;
export type ChannelAccess = Pick<ServerChannel, "view_role_ids" | "post_role_ids">;

const createdServer = z.object({ server: namedResource, default_channel: serverChannel });
const serverInvite = z.object({ token: z.string() });

export async function listServers() {
  return z.array(serverSummary).parse(await http<unknown>("/servers"));
}

export async function createServer(name: string) {
  return createdServer.parse(await http<unknown>("/servers", { method: "POST", body: { name } }));
}

export async function listServerChannels(serverId: string) {
  return z.array(serverChannel).parse(await http<unknown>(`/servers/${serverId}/channels`));
}

export async function createServerInvite(serverId: string) {
  return serverInvite.parse(await http<unknown>(`/servers/${serverId}/invite`, { method: "POST" }));
}

export function revokeServerInvite(serverId: string) {
  return http<undefined>(`/servers/${serverId}/invite`, { method: "DELETE" });
}

export async function joinServer(token: string) {
  return namedResource.parse(
    await http<unknown>("/servers/join", { method: "POST", body: { token } }),
  );
}

export async function createChannel(serverId: string, name: string, access: ChannelAccess) {
  return serverChannel.parse(
    await http<unknown>(`/servers/${serverId}/channels`, {
      method: "POST",
      body: { name, access },
    }),
  );
}

export async function updateChannel(
  serverId: string,
  channelId: string,
  name: string,
  access: ChannelAccess,
) {
  return serverChannel.parse(
    await http<unknown>(`/servers/${serverId}/channels/${channelId}`, {
      method: "PATCH",
      body: { name, access },
    }),
  );
}

export function deleteChannel(serverId: string, channelId: string) {
  return http<undefined>(`/servers/${serverId}/channels/${channelId}`, { method: "DELETE" });
}

export async function renameServer(serverId: string, name: string) {
  return namedResource.parse(
    await http<unknown>(`/servers/${serverId}`, { method: "PATCH", body: { name } }),
  );
}

const serverMember = namedResource.extend({
  is_owner: z.boolean(),
  role_ids: z.array(z.string()),
});
export type ServerMember = z.infer<typeof serverMember>;

const membersPage = z.object({
  members: z.array(serverMember),
  next_after_id: z.string().nullable(),
});

export function useServerMembers(serverId: string, kind: "members" | "bans") {
  const userId = useAuth((state) => state.user?.id);
  return useInfiniteQuery({
    queryKey: [`server-${kind}`, userId, serverId],
    queryFn: async ({ pageParam }) => {
      const cursor = encodeURIComponent(pageParam);
      return membersPage.parse(
        await http<unknown>(`/servers/${serverId}/${kind}?after_id=${cursor}`),
      );
    },
    initialPageParam: "0",
    getNextPageParam: (page) => page.next_after_id ?? undefined,
    select: (data) => data.pages.flatMap((page) => page.members),
    retry: false,
  });
}

export function banServerMember(serverId: string, userId: string) {
  return http<undefined>(`/servers/${serverId}/bans/${userId}`, { method: "POST" });
}

export function kickServerMember(serverId: string, userId: string) {
  return http<undefined>(`/servers/${serverId}/members/${userId}`, { method: "DELETE" });
}

export function leaveServer(serverId: string) {
  return http<undefined>(`/servers/${serverId}/leave`, { method: "POST" });
}

export function unbanServerMember(serverId: string, userId: string) {
  return http<undefined>(`/servers/${serverId}/bans/${userId}`, { method: "DELETE" });
}
