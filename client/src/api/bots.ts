import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";

import { useAuth } from "../stores/auth";
import { http } from "./http";

const bot = z.object({ id: z.string(), name: z.string(), created_at: z.string() });
const botKey = z.object({
  id: z.string(),
  name: z.string(),
  created_at: z.string(),
  revoked_at: z.string().nullable(),
});
const issuedKey = z.object({ key: botKey, token: z.string() });

export type Bot = z.infer<typeof bot>;
export type BotKey = z.infer<typeof botKey>;
export type IssuedBotKey = z.infer<typeof issuedKey>;

const botServer = z.object({ id: z.string(), name: z.string() });

type UserId = string | undefined;
const botsKey = (userId: UserId) => ["bots", userId] as const;
const keysKey = (userId: UserId, botId: string) => ["bots", userId, botId, "keys"] as const;
const serversKey = (userId: UserId, botId: string) => ["bots", userId, botId, "servers"] as const;

function useUserId() {
  return useAuth((state) => state.user?.id);
}

export function useBots() {
  const userId = useUserId();
  return useQuery({
    queryKey: botsKey(userId),
    queryFn: async () => z.array(bot).parse(await http<unknown>("/bots")),
  });
}

export function useCreateBot() {
  const userId = useUserId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (name: string) =>
      bot.parse(await http<unknown>("/bots", { method: "POST", body: { name } })),
    onSuccess: (created) => {
      queryClient.setQueryData<Bot[]>(botsKey(userId), (old) => [...(old ?? []), created]);
    },
  });
}

export function useBotKeys(botId: string) {
  const userId = useUserId();
  return useQuery({
    queryKey: keysKey(userId, botId),
    queryFn: async () => z.array(botKey).parse(await http<unknown>(`/bots/${botId}/keys`)),
  });
}

export function useIssueBotKey(botId: string) {
  const userId = useUserId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (name: string) =>
      issuedKey.parse(
        await http<unknown>(`/bots/${botId}/keys`, { method: "POST", body: { name } }),
      ),
    onSuccess: ({ key }) => {
      queryClient.setQueryData<BotKey[]>(keysKey(userId, botId), (old) => [...(old ?? []), key]);
    },
  });
}

export function useRevokeBotKey(botId: string) {
  const userId = useUserId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (keyId: string) =>
      http<undefined>(`/bots/${botId}/keys/${keyId}`, { method: "DELETE" }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: keysKey(userId, botId) }),
  });
}

export function useBotServers(botId: string) {
  const userId = useUserId();
  return useQuery({
    queryKey: serversKey(userId, botId),
    queryFn: async () => z.array(botServer).parse(await http<unknown>(`/bots/${botId}/servers`)),
  });
}

export function useSetBotServer(botId: string) {
  const userId = useUserId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ serverId, member }: { serverId: string; member: boolean }) =>
      http<undefined>(`/bots/${botId}/servers/${serverId}`, { method: member ? "PUT" : "DELETE" }),
    onSettled: (_, __, { serverId }) =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: serversKey(userId, botId) }),
        queryClient.invalidateQueries({ queryKey: ["server-members", userId, serverId] }),
      ]),
  });
}
