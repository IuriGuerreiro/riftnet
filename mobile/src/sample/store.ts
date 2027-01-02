import { create } from "zustand";

interface ShellState {
  serverId: string | null;
  channelId: string | null;
  inCall: boolean;
  muted: boolean;
  offline: boolean;
  noServers: boolean;
  set: (patch: Partial<Omit<ShellState, "set">>) => void;
}

export const useShell = create<ShellState>()((set) => ({
  serverId: null,
  channelId: "match-review",
  inCall: false,
  muted: false,
  offline: false,
  noServers: false,
  set,
}));
