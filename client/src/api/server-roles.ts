import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";

import { useAuth } from "../stores/auth";
import { http } from "./http";
import { forgetServer, isServerUnavailable, refreshServer } from "./server-access";
import { permissionList, type ServerPermission } from "./servers";

const role = z.object({
  id: z.string(),
  kind: z.enum(["everyone", "custom", "admin"]),
  name: z.string(),
  color: z.number(),
  permissions: permissionList,
  position: z.number(),
});
export type ServerRole = z.infer<typeof role>;

export interface RoleDraft {
  name: string;
  color: number;
  permissions: ServerPermission[];
}

export function useServerRoles(serverId: string) {
  const userId = useAuth((state) => state.user?.id);
  return useQuery({
    queryKey: ["server-roles", userId, serverId],
    queryFn: async () => z.array(role).parse(await http<unknown>(`/servers/${serverId}/roles`)),
    retry: false,
  });
}

export async function createRole(serverId: string, draft: RoleDraft) {
  return role.parse(
    await http<unknown>(`/servers/${serverId}/roles`, { method: "POST", body: draft }),
  );
}

export async function updateRole(serverId: string, roleId: string, changes: Partial<RoleDraft>) {
  return role.parse(
    await http<unknown>(`/servers/${serverId}/roles/${roleId}`, { method: "PATCH", body: changes }),
  );
}

export function deleteRole(serverId: string, roleId: string) {
  return http<undefined>(`/servers/${serverId}/roles/${roleId}`, { method: "DELETE" });
}

export function orderRoles(serverId: string, highestFirst: string[]) {
  return http<unknown>(`/servers/${serverId}/roles/order`, {
    method: "PUT",
    body: { role_ids: highestFirst },
  });
}

export function setMemberRole(serverId: string, memberId: string, roleId: string, on: boolean) {
  return http<undefined>(`/servers/${serverId}/members/${memberId}/roles/${roleId}`, {
    method: on ? "PUT" : "DELETE",
  });
}

export function useServerMutation<Args, Result>(
  serverId: string,
  mutationFn: (args: Args) => Promise<Result>,
) {
  const queryClient = useQueryClient();
  const userId = useAuth((state) => state.user?.id);
  return useMutation({
    mutationFn,
    onSuccess: () => refreshServer(queryClient, userId, serverId),
    onError: (error) => {
      if (isServerUnavailable(error)) forgetServer(queryClient, userId, serverId);
    },
  });
}
