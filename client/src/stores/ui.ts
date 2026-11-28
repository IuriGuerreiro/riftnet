import { create } from "zustand";

export type MainView = "home" | "chat";
export type HomeTab = "chats" | "friends" | "requests";

interface UiState {
  view: MainView;
  homeTab: HomeTab;
  membersOpen: boolean;
  stageOpen: boolean;
  setStageOpen: (open: boolean) => void;
  showChat: () => void;
  showHome: () => void;
  showFriends: () => void;
  setHomeTab: (tab: HomeTab) => void;
  toggleMembers: () => void;
}

export const useUi = create<UiState>()((set) => ({
  view: "home",
  homeTab: "chats",
  membersOpen: true,
  stageOpen: false,
  setStageOpen: (stageOpen) => set({ stageOpen }),
  showChat: () => set({ view: "chat", homeTab: "chats" }),
  showHome: () => set({ view: "home" }),
  showFriends: () => set({ homeTab: "friends" }),
  setHomeTab: (homeTab) => set({ homeTab }),
  toggleMembers: () => set((s) => ({ membersOpen: !s.membersOpen })),
}));
