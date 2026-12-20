import { useQuery } from "@tanstack/react-query";
import { z } from "zod";

import { http } from "./http";

const embedPreview = z.object({
  provider: z.string(),
  url: z.string(),
  title: z.string().nullish(),
  author: z.string().nullish(),
  text: z.string().nullish(),
  thumbnail_url: z.string().nullish(),
});
export type EmbedPreview = z.infer<typeof embedPreview>;

export async function fetchEmbedPreview(url: string): Promise<EmbedPreview> {
  return embedPreview.parse(await http<unknown>(`/embeds/preview?url=${encodeURIComponent(url)}`));
}

export function useEmbedPreview(url: string) {
  return useQuery({
    queryKey: ["embed-preview", url],
    queryFn: () => fetchEmbedPreview(url),
    staleTime: Infinity,
    gcTime: 60 * 60 * 1000,
    retry: false,
  });
}
