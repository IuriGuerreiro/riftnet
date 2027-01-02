import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { useAuth } from "@/stores/auth";
import { useConnection } from "@/stores/connection";

import { http } from "./http";

interface Activity {
  server_id: string;
  channel_id: string;
  latest: string;
  mentions: number;
}

export function useUnreadChannels() {
  const user = useAuth((s) => s.user?.id);
  return (
    useQuery({
      queryKey: ["server-unread", user],
      enabled: !!user,
      queryFn: () => http<Activity[]>("/servers/unread"),
      staleTime: 5000,
      refetchInterval: 60000,
      retry: false,
    }).data ?? []
  );
}

export function useUnreadUpdates() {
  const client = useQueryClient();
  const ws = useConnection((s) => s.ws);
  const user = useAuth((s) => s.user?.id);
  useEffect(() => {
    if (!ws || !user) return;
    const refresh = () => void client.invalidateQueries({ queryKey: ["server-unread", user] });
    refresh();
    let timer: number | undefined;
    const stop = ws.addPushListener(({ case: event }) => {
      if (
        event !== "channelMessage" &&
        event !== "channelMessageUpdated" &&
        event !== "channelMessageDeleted" &&
        event !== "serverRemoved" &&
        event !== "serverUpdated"
      )
        return;
      timer ??= window.setTimeout(() => {
        timer = undefined;
        refresh();
      }, 250);
    });
    return () => {
      stop();
      window.clearTimeout(timer);
    };
  }, [client, user, ws]);
}

export function useReadChannel(server: string, channel: string, newest?: bigint) {
  const client = useQueryClient();
  const user = useAuth((s) => s.user?.id);
  const latest = useUnreadChannels().find((a) => a.channel_id === channel)?.latest;
  useEffect(() => {
    if (!user || !latest || !newest || newest < BigInt(latest)) return;
    const mark = () => {
      if (document.hidden) return;
      void http(`/servers/${server}/channels/${channel}/read/${latest}`, { method: "PUT" })
        .then(() => {
          client.setQueryData<Activity[]>(["server-unread", user], (rows) =>
            rows?.filter((r) => r.channel_id !== channel || r.latest !== latest),
          );
        })
        .catch(() => {});
    };
    mark();
    document.addEventListener("visibilitychange", mark);
    return () => document.removeEventListener("visibilitychange", mark);
  }, [server, channel, newest, latest, user, client]);
}
