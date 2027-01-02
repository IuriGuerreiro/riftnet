import { useNavigate } from "@tanstack/react-router";

import { useChat } from "@/stores/chat";
import { useConnection } from "@/stores/connection";
import { useUi } from "@/stores/ui";

export function useOpenPlace() {
  const navigate = useNavigate({ from: "/" });
  const ws = useConnection((s) => s.ws);
  const select = useChat((s) => s.select);
  const openDm = useChat((s) => s.openDm);
  const { showChat, showFriends, showCall } = useUi();

  return {
    conversation: (id: bigint) => {
      void navigate({ search: {} });
      showChat();
      if (ws) void select(ws, id);
    },
    call: (id: bigint) => {
      void navigate({ search: {} });
      showCall();
      if (ws && useChat.getState().selected !== id) void select(ws, id);
    },
    dm: (username: string) => {
      if (!ws) return;
      void navigate({ search: {} });
      showChat();
      void openDm(ws, username);
    },
    channel: (server: string, channel: string) => void navigate({ search: { server, channel } }),
    friends: () => {
      void navigate({ search: {} });
      showFriends();
    },
  };
}
