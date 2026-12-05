import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";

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

const botsKey = ["bots"] as const;
const keysKey = (botId: string) => ["bots", botId, "keys"] as const;

export function useBots() {
  return useQuery({
    queryKey: botsKey,
    queryFn: async () => z.array(bot).parse(await http<unknown>("/bots")),
  });
}

export function useCreateBot() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (name: string) =>
      bot.parse(await http<unknown>("/bots", { method: "POST", body: { name } })),
    onSuccess: (created) => {
      queryClient.setQueryData<Bot[]>(botsKey, (old) => [...(old ?? []), created]);
    },
  });
}

export function useBotKeys(botId: string) {
  return useQuery({
    queryKey: keysKey(botId),
    queryFn: async () => z.array(botKey).parse(await http<unknown>(`/bots/${botId}/keys`)),
  });
}

export function useIssueBotKey(botId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (name: string) =>
      issuedKey.parse(
        await http<unknown>(`/bots/${botId}/keys`, { method: "POST", body: { name } }),
      ),
    onSuccess: ({ key }) => {
      queryClient.setQueryData<BotKey[]>(keysKey(botId), (old) => [...(old ?? []), key]);
    },
  });
}

export function useRevokeBotKey(botId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (keyId: string) =>
      http<undefined>(`/bots/${botId}/keys/${keyId}`, { method: "DELETE" }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: keysKey(botId) }),
  });
}
