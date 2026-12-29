import { useQuery } from "@tanstack/react-query";
import { z } from "zod";

import { useAuth } from "../stores/auth";
import { http } from "./http";
import { useServerMutation } from "./server-roles";

const category = z.object({ id: z.string(), name: z.string() });
export type Category = z.infer<typeof category>;
export type LayoutChange =
  | { action: "create"; name: string }
  | { action: "rename"; id: string; name: string }
  | { action: "delete"; id: string }
  | { action: "move_category"; id: string; before?: string }
  | { action: "move_channel"; id: string; category?: string; before?: string };

export function useLayoutChange(serverId: string) {
  return useServerMutation(serverId, (body: LayoutChange) =>
    http<undefined>(`/servers/${serverId}/categories`, { method: "PATCH", body }),
  );
}

export function useCategories(serverId: string) {
  const userId = useAuth((s) => s.user?.id);
  return useQuery({
    queryKey: ["server-categories", userId, serverId],
    queryFn: async () =>
      z.array(category).parse(await http<unknown>(`/servers/${serverId}/categories`)),
    retry: false,
  });
}
