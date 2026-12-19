import { z } from "zod";
import { create } from "zustand";
import { persist } from "zustand/middleware";

import type { Call } from "@/gen/v1/calls_pb";

export type P2pView =
  { state: "server" } | { state: "asking" | "asked" | "agreed"; requestId: bigint };

export function p2pView(call: Pick<Call, "p2p"> | null, me: bigint | undefined): P2pView {
  const p = call?.p2p;
  if (!p || me === undefined) return { state: "server" };
  const requestId = p.requestId;
  if (p.accepted) return { state: "agreed", requestId };
  return { state: p.requesterId === me ? "asking" : "asked", requestId };
}

const savedSchema = z.object({ trusted: z.array(z.string()).catch([]) }).catch({ trusted: [] });

export function restoreTrust(saved: unknown) {
  return savedSchema.parse(saved);
}

// INVARIANT: trust is per account, as people sharing this device must not expose each other's IP.
const trustKey = (me: bigint, friend: bigint) => `${me}:${friend}`;

interface P2pTrust {
  trusted: string[];
  setTrusted: (me: bigint, friend: bigint, trusted: boolean) => void;
}

export const useP2pTrust = create<P2pTrust>()(
  persist(
    (set) => ({
      trusted: [],
      setTrusted: (me, friend, on) =>
        set(({ trusted }) => {
          const key = trustKey(me, friend);
          const rest = trusted.filter((k) => k !== key);
          return { trusted: on ? [...rest, key] : rest };
        }),
    }),
    {
      name: "p2p-trust",
      partialize: ({ trusted }) => ({ trusted }),
      merge: (saved, current) => ({ ...current, ...restoreTrust(saved) }),
    },
  ),
);

export function isTrusted(trusted: string[], me: bigint | undefined, friend: bigint | undefined) {
  return me !== undefined && friend !== undefined && trusted.includes(trustKey(me, friend));
}
