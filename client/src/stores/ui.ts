import { create } from "zustand";

export type MainView = "home" | "chat";
export type HomeTab = "chats" | "friends" | "requests";

export type CallView = "minimized" | "full" | "split";

interface UiState {
  view: MainView;
  homeTab: HomeTab;
  navOpen: boolean;
  setNavOpen: (open: boolean) => void;
  membersOpen: boolean;
  callView: CallView;
  setCallView: (view: CallView) => void;
  showChat: () => void;
  showCall: () => void;
  showHome: () => void;
  showFriends: () => void;
  setHomeTab: (tab: HomeTab) => void;
  toggleMembers: () => void;
}

export const useUi = create<UiState>()((set) => ({
  view: "home",
  homeTab: "chats",
  navOpen: false,
  setNavOpen: (navOpen) => set({ navOpen }),
  membersOpen: true,
  callView: "minimized",
  setCallView: (callView) => set({ callView, navOpen: false }),
  showChat: () => set({ navOpen: false, view: "chat", homeTab: "chats", callView: "minimized" }),
  showCall: () => set({ navOpen: false, view: "chat", homeTab: "chats", callView: "split" }),
  showHome: () => set({ view: "home", callView: "minimized" }),
  showFriends: () => set({ homeTab: "friends" }),
  setHomeTab: (homeTab) => set({ homeTab }),
  toggleMembers: () => set((s) => ({ membersOpen: !s.membersOpen })),
}));
