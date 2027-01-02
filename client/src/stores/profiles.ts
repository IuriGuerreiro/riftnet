import { create } from "zustand";
import { shallow } from "zustand/shallow";

import type { User as JsonUser } from "../api/types";
import type { WsClient } from "../api/ws";
import type { User as ProtoUser } from "../gen/v1/users_pb";
import { useAuth } from "./auth";
import { useChat } from "./chat";
import { useFriends } from "./friends";

export type Profile = ReturnType<typeof fromJson>;

export function fromJson(u: JsonUser) {
  return {
    id: u.id,
    username: u.username,
    displayName: u.display_name,
    bio: u.bio ?? null,
    customStatus: u.custom_status ?? null,
    avatarHash: u.avatar_hash ?? null,
    bannerHash: u.banner_hash ?? null,
    accentColor: u.accent_color ?? null,
    pronouns: u.pronouns ?? null,
    nameColor: u.name_color ?? null,
    statusEmoji: u.status_emoji ?? null,
    links: u.links ?? [],
  };
}

export function fromProto(u: ProtoUser): Profile {
  return {
    id: u.id.toString(),
    username: u.username || null,
    displayName: u.displayName || null,
    bio: u.bio || null,
    customStatus: u.customStatus || null,
    avatarHash: u.avatarHash || null,
    bannerHash: u.bannerHash || null,
    accentColor: u.accentColor || null,
    pronouns: u.pronouns || null,
    nameColor: u.nameColor || null,
    statusEmoji: u.statusEmoji || null,
    links: u.links,
  };
}

export function fromBot(id: bigint, name: string): Profile {
  return {
    id: id.toString(),
    username: null,
    displayName: name,
    bio: null,
    customStatus: null,
    avatarHash: null,
    bannerHash: null,
    accentColor: null,
    pronouns: null,
    nameColor: null,
    statusEmoji: null,
    links: [],
  };
}

export function nameOf(p: Pick<Profile, "displayName" | "username" | "id"> | undefined): string {
  if (!p) return "Someone";
  return p.displayName ?? (p.username ? `@${p.username}` : p.id);
}

export function statusOf(p: Profile | undefined): string {
  return [p?.statusEmoji, p?.customStatus].filter(Boolean).join(" ");
}

function same(a: Profile | undefined, b: Profile): boolean {
  return !!a && shallow(a.links, b.links) && shallow({ ...a, links: b.links }, b);
}

interface ProfilesStore {
  byId: Record<string, Profile>;
  put: (profiles: Profile[]) => void;
  seed: (profiles: Profile[]) => void;
  attach: (ws: WsClient) => void;
}

let stopListening: (() => void) | undefined;

export const useProfiles = create<ProfilesStore>()((set, get) => ({
  byId: {},

  put: (profiles) => {
    const byId = get().byId;
    const changed = profiles.filter((p) => !same(byId[p.id], p));
    if (changed.length === 0) return;
    const next = { ...byId };
    for (const p of changed) next[p.id] = p;
    set({ byId: next });
  },

  seed: (profiles) => {
    const byId = get().byId;
    const missing = profiles.filter((p) => !byId[p.id]);
    if (missing.length) get().put(missing);
  },

  attach: (ws) => {
    stopListening?.();
    stopListening = ws.addPushListener((payload) => {
      if (payload.case !== "userUpdated" || !payload.value.user) return;
      const pushed = payload.value.user;
      const p = fromProto(pushed);
      get().put([p]);
      patchSnapshots(pushed, p);
    });
  },
}));

export function useProfile(id: string | bigint | undefined): Profile | undefined {
  return useProfiles((s) => (id === undefined ? undefined : s.byId[id.toString()]));
}

function patchSnapshots(u: ProtoUser, profile: Profile) {
  const { id } = profile;
  const chat = useChat.getState();
  if (chat.conversations.some((c) => c.members.some((m) => m.id === u.id))) {
    useChat.setState({
      conversations: chat.conversations.map((c) =>
        c.members.some((m) => m.id === u.id)
          ? { ...c, members: c.members.map((m) => (m.id === u.id ? u : m)) }
          : c,
      ),
    });
  }
  const { list } = useFriends.getState();
  const json: JsonUser = {
    id,
    username: profile.username,
    display_name: profile.displayName,
    bio: profile.bio,
    custom_status: profile.customStatus,
    avatar_hash: profile.avatarHash,
    banner_hash: profile.bannerHash,
    accent_color: profile.accentColor,
    pronouns: profile.pronouns,
    name_color: profile.nameColor,
    status_emoji: profile.statusEmoji,
    links: profile.links,
  };
  const patch = (rows: typeof list.friends) =>
    rows.map((f) => (f.user.id === id ? { ...f, user: json } : f));
  if ([...list.friends, ...list.incoming, ...list.outgoing].some((f) => f.user.id === id)) {
    useFriends.setState({
      list: {
        friends: patch(list.friends),
        incoming: patch(list.incoming),
        outgoing: patch(list.outgoing),
      },
    });
  }
  const auth = useAuth.getState();
  if (auth.user?.id === id) auth.setUser({ ...auth.user, ...json });
}

useAuth.subscribe((s, prev) => {
  if (prev.refreshToken && !s.refreshToken) useProfiles.setState({ byId: {} });
});
