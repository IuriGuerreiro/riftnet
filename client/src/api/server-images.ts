import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { useAuth } from "../stores/auth";
import { http } from "./http";

export type ServerImage = "icon" | "banner";

export function changeServerImage(serverId: string, kind: ServerImage, file: Blob | null) {
  return http<undefined>(
    `/servers/${serverId}/${kind}`,
    file ? { method: "PUT", raw: file } : { method: "DELETE" },
  );
}

export function useServerImage(id: string, kind: ServerImage, hash?: string | null) {
  const userId = useAuth((s) => s.user?.id);
  const [failed, setFailed] = useState<{ hash: string; url: string }>();
  const { data: url, refetch } = useQuery({
    queryKey: ["server-image", userId, id, kind, hash],
    enabled: !!hash && !!userId,
    staleTime: 4 * 60_000,
    gcTime: 4 * 60_000,
    retry: false,
    queryFn: async () => (await http<{ url: string }>(`/servers/${id}/${kind}/${hash}`)).url,
  });
  return {
    src: failed?.url === url ? undefined : url,
    onError: () => {
      if (!hash || !url) return;
      setFailed({ hash, url });
      if (failed?.hash !== hash) void refetch();
    },
  };
}
