import { Phone, PhoneOff } from "lucide-react";

import type { WsClient } from "@/api/ws";
import { Avatar } from "@/components/Avatar";
import { Button } from "@/components/ui/button";
import { useCalls } from "@/stores/calls";
import { useChat } from "@/stores/chat";
import { useUi } from "@/stores/ui";

export function IncomingCall({
  ws,
  callerName,
}: {
  ws: WsClient | null;
  callerName: (id: bigint) => string;
}) {
  const { incoming, accept, decline } = useCalls();
  const showChat = useUi((s) => s.showChat);
  const setStageOpen = useUi((s) => s.setStageOpen);
  if (!incoming || !ws) return null;
  const name = callerName(incoming.callerId);

  return (
    <div
      role="alertdialog"
      aria-label={`${name} is calling`}
      className="animate-in fade-in slide-in-from-top-4 w-80 max-w-full rounded-2xl border border-success/30 bg-popover p-4 shadow-2xl shadow-black/40"
    >
      <div className="flex items-center gap-3">
        <span className="animate-pulse rounded-full motion-reduce:animate-none [&>*]:size-12!">
          <Avatar userId={incoming.callerId} size="md" />
        </span>
        <div className="min-w-0">
          <p className="truncate font-semibold">{name}</p>
          <p className="text-xs font-semibold tracking-wide text-success">Incoming voice call…</p>
        </div>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <Button variant="destructive" onClick={() => void decline(ws)}>
          <PhoneOff /> Decline
        </Button>
        <Button
          className="bg-success text-ink hover:bg-success/85"
          onClick={() => {
            const conversationId = incoming.conversationId;
            void accept(ws).then(() => {
              void useChat.getState().select(ws, conversationId);
              showChat();
              setStageOpen(true);
            });
          }}
        >
          <Phone /> Answer
        </Button>
      </div>
    </div>
  );
}
