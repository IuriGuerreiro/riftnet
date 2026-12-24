import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { seedOwnPresence } from "@/api/presence-settings";
import { usePresenceSettings } from "@/api/presence-settings-query";

import {
  forgetServer,
  onServerRemoved,
  onServerUpdated,
  refreshServer,
  refreshServerAccess,
} from "../../api/server-access";
import { useAuth } from "../../stores/auth";
import { useCalls } from "../../stores/calls";
import { useChat } from "../../stores/chat";
import { useConnection } from "../../stores/connection";
import { useFriends } from "../../stores/friends";
import { usePresence } from "../../stores/presence";
import { fromBot, fromJson, fromProto, nameOf, useProfiles } from "../../stores/profiles";
import { useSafety } from "../../stores/safety";
import { useTyping } from "../../stores/typing";

export function useRealtime() {
  const { ws, user: me, connect, disconnect } = useConnection();
  const queryClient = useQueryClient();
  const userId = useAuth((state) => state.user?.id);
  useEffect(() => {
    if (!ws) return;
    const removed = onServerRemoved(ws, (serverId) => forgetServer(queryClient, userId, serverId));
    const updated = onServerUpdated(
      ws,
      (serverId) => void refreshServer(queryClient, userId, serverId),
    );
    void refreshServerAccess(queryClient, userId).catch(() => {});
    return () => {
      removed();
      updated();
    };
  }, [ws, queryClient, userId]);

  useEffect(() => {
    void connect();
    return () => {
      disconnect();
      useTyping.getState().reset();
      useSafety.getState().reset();
    };
  }, [connect, disconnect]);

  useEffect(() => {
    if (!ws) return;
    if (me) void useChat.getState().attach(ws, me.id);
    useCalls.getState().attach(ws, me?.id);
    void useFriends.getState().attach(ws);
    void useSafety.getState().attach(ws);
    if (me) useTyping.getState().attach(ws, me.id);
    usePresence.getState().attach(ws);
    useProfiles.getState().attach(ws);
  }, [ws, me]);
}

export function useKnownUsers() {
  const { ws, user: me } = useConnection();
  const self = useAuth((s) => s.user);
  const conversations = useChat((s) => s.conversations);
  const friendList = useFriends((s) => s.list);
  const callBots = useCalls((s) => (s.current ?? s.incoming)?.bots);

  useEffect(() => {
    if (!callBots?.length) return;
    useProfiles.getState().seed(callBots.map((b) => fromBot(b.userId, b.name)));
  }, [callBots]);

  useEffect(() => {
    useProfiles.getState().put([
      ...conversations.flatMap((c) => c.members.map(fromProto)),
      ...[...friendList.friends, ...friendList.incoming, ...friendList.outgoing].map((f) =>
        fromJson(f.user),
      ),
      // WARN: the connection user is stale; the auth user stays current, so it goes last.
      ...(self ? [fromJson(self)] : []),
    ]);
  }, [self, conversations, friendList]);

  const watchedIds = [
    ...friendList.friends.map((f) => f.user.id),
    ...conversations.flatMap((c) => c.members.map((m) => m.id.toString())),
  ]
    .filter((id) => id !== me?.id.toString())
    .sort()
    .join(",");
  useEffect(() => {
    if (ws && watchedIds) void usePresence.getState().load(ws, [...new Set(watchedIds.split(","))]);
  }, [ws, watchedIds]);
}

export function useNameFor() {
  const profiles = useProfiles((s) => s.byId);
  return (id: bigint | string | undefined) =>
    id === undefined ? "Someone" : nameOf(profiles[id.toString()]);
}

export function useOwnPresence() {
  const { ws, user: me } = useConnection();
  const userId = me?.id.toString();
  const settings = usePresenceSettings(userId, ws !== null);
  useEffect(() => {
    if (userId && settings.data) seedOwnPresence(userId, settings.data);
  }, [userId, settings.data]);
}
