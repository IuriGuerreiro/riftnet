import { create } from "zustand";

import { http } from "../api/http";
import type { Friend, FriendsList, FriendState as JsonFriendState } from "../api/types";
import type { WsClient } from "../api/ws";
import { FriendState, type FriendUpdated } from "../gen/v1/friends_pb";
import { withRequestError } from "./request";

interface FriendsStore {
  list: FriendsList;
  error: string | null;
  attach: (ws: WsClient) => Promise<void>;
  sendRequest: (username: string) => Promise<boolean>;
  accept: (userId: string) => Promise<void>;
  deleteRequest: (userId: string) => Promise<void>;
  removeFriend: (userId: string) => Promise<void>;
}

const empty: FriendsList = { friends: [], incoming: [], outgoing: [] };
const lists = ["friends", "incoming", "outgoing"] as const;
const listFor: Record<JsonFriendState, (typeof lists)[number]> = {
  friend: "friends",
  incoming: "incoming",
  outgoing: "outgoing",
};

let stopListening: (() => void) | undefined;

export const useFriends = create<FriendsStore>()((set, get) => {
  function upsert(userId: string, entry: Friend | null) {
    const next = { ...get().list };
    for (const name of lists) next[name] = next[name].filter((f) => f.user.id !== userId);
    if (entry) next[listFor[entry.state]] = [entry, ...next[listFor[entry.state]]];
    set({ list: next });
  }

  function onFriendUpdated(update: FriendUpdated) {
    if (!update.user) return;
    const user = {
      id: update.user.id.toString(),
      username: update.user.username,
      display_name: update.user.displayName || null,
    };
    const state: JsonFriendState | null =
      update.state === FriendState.FRIEND
        ? "friend"
        : update.state === FriendState.INCOMING
          ? "incoming"
          : update.state === FriendState.OUTGOING
            ? "outgoing"
            : null;
    upsert(user.id, state ? { user, state, since: new Date().toISOString() } : null);
  }

  const run = withRequestError(set);

  async function remove(userId: string, path: string) {
    await run(async () => {
      await http<undefined>(path, { method: "DELETE" });
      upsert(userId, null);
    });
  }

  return {
    list: empty,
    error: null,

    attach: async (ws) => {
      stopListening?.();
      stopListening = ws.addPushListener((payload) => {
        if (payload.case === "friendUpdated") onFriendUpdated(payload.value);
      });
      const list = await run(() => http<FriendsList>("/friends"));
      if (list) set({ list });
    },

    sendRequest: async (username) => {
      const entry = await run(() =>
        http<Friend>("/friends/requests", { method: "POST", body: { username } }),
      );
      if (entry) upsert(entry.user.id, entry);
      return !!entry;
    },

    accept: async (userId) => {
      const entry = await run(() =>
        http<Friend>(`/friends/requests/${userId}/accept`, { method: "POST" }),
      );
      if (entry) upsert(userId, entry);
    },

    deleteRequest: (userId) => remove(userId, `/friends/requests/${userId}`),
    removeFriend: (userId) => remove(userId, `/friends/${userId}`),
  };
});
