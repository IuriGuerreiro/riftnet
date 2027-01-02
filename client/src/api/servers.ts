import { useInfiniteQuery } from "@tanstack/react-query";
import { z } from "zod";

import { useAuth } from "../stores/auth";
import { http } from "./http";

const namedResource = z.object({ id: z.string(), name: z.string() });
export const permissionList = z.array(
  z.enum(["manage_server", "manage_roles", "manage_channels", "invite", "kick", "ban"]),
);
export type ServerPermission = z.infer<typeof permissionList>[number];
const ALL_PERMISSIONS: ServerPermission[] = [
  "manage_server",
  "manage_roles",
  "manage_channels",
  "invite",
  "kick",
  "ban",
];

const serverSummary = namedResource
  .extend({
    is_owner: z.boolean(),
    icon_hash: z.string().nullish(),
    banner_hash: z.string().nullish(),
    nickname: z.string().nullish(),
    permissions: permissionList.optional(),
    rank: z.number().optional(),
  })
  .transform((server) => ({
    ...server,
    permissions: server.permissions ?? (server.is_owner ? [...ALL_PERMISSIONS] : []),
    rank: server.rank ?? (server.is_owner ? Number.MAX_SAFE_INTEGER : 0),
  }));
export type ServerSummary = z.infer<typeof serverSummary>;

const serverChannel = namedResource.extend({
  category_id: z.string().nullish(),
  can_post: z.boolean().optional(),
  view_role_ids: z.array(z.string()).optional(),
  post_role_ids: z.array(z.string()).optional(),
});
export type ServerChannel = z.infer<typeof serverChannel>;
export interface ChannelAccess {
  view_role_ids: string[];
  post_role_ids: string[];
}

export function channelCanPost(channel: ServerChannel | undefined) {
  return channel?.can_post ?? true;
}

export function channelIsPrivate(channel: ServerChannel | undefined, serverId: string) {
  if (!channel?.view_role_ids) return false;
  return !channel.view_role_ids.includes(serverId);
}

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

export async function createChannel(
  serverId: string,
  name: string,
  access: ChannelAccess,
  categoryId?: string,
) {
  return serverChannel.parse(
    await http<unknown>(`/servers/${serverId}/channels`, {
      method: "POST",
      body: { name, access, category_id: categoryId },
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
  role_ids: z.array(z.string()).default([]),
  nickname: z.string().nullish(),
  name_color: z.number().nullish(),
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

export function setServerNickname(serverId: string, nickname: string) {
  return http<undefined>(`/servers/${serverId}/members/me/nickname`, {
    method: "PUT",
    body: { nickname },
  });
}

export function unbanServerMember(serverId: string, userId: string) {
  return http<undefined>(`/servers/${serverId}/bans/${userId}`, { method: "DELETE" });
}
