import { Phone, PhoneOff } from "lucide-react";
import { useState } from "react";

import type { WsClient } from "@/api/ws";
import { Avatar } from "@/components/Avatar";
import { Button } from "@/components/ui/button";
import { useOpenPlace } from "@/features/shell/useOpen";
import { useCalls } from "@/stores/calls";

export function IncomingCall({
  ws,
  callerName,
}: {
  ws: WsClient | null;
  callerName: (id: bigint) => string;
}) {
  const { incoming, error, accept, decline } = useCalls();
  const go = useOpenPlace();
  const [answering, setAnswering] = useState<bigint | null>(null);
  if (!incoming || !ws) return null;
  const name = callerName(incoming.callerId);
  const connecting = answering === incoming.id;

  return (
    <div
      role="alertdialog"
      aria-label={`${name} is calling`}
      className="animate-in fade-in slide-in-from-top-4 w-80 max-w-full rounded-2xl border border-border bg-popover p-4 shadow-2xl"
    >
      <div className="flex items-center gap-3">
        <span className="animate-pulse rounded-full motion-reduce:animate-none [&>*]:size-12!">
          <Avatar userId={incoming.callerId} size="md" />
        </span>
        <div className="min-w-0">
          <p className="truncate font-semibold">{name}</p>
          <p className="text-xs text-muted-foreground">Incoming voice call…</p>
        </div>
      </div>
      {error && (
        <p role="alert" className="mt-3 text-xs text-destructive">
          Couldn't answer: {error}
        </p>
      )}
      <div className="mt-4 grid grid-cols-2 gap-2">
        <Button variant="destructive" onClick={() => void decline(ws)}>
          <PhoneOff /> Decline
        </Button>
        <Button
          variant="default"
          className="bg-success text-ink hover:bg-success/85"
          disabled={connecting}
          onClick={() => {
            setAnswering(incoming.id);
            void accept(ws).finally(() => setAnswering(null));
            go.call(incoming.conversationId);
          }}
        >
          <Phone /> {connecting ? "Connecting…" : "Answer"}
        </Button>
      </div>
    </div>
  );
}
