import { Bot as BotIcon } from "lucide-react";
import { useState } from "react";

import { useBots } from "@/api/bots";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { Call } from "@/gen/v1/calls_pb";
import { cn } from "@/lib/utils";
import { setCallBot } from "@/stores/calls";
import { useConnection } from "@/stores/connection";

function BotRow({
  name,
  status,
  action,
  busy,
  onClick,
}: {
  name: string;
  status?: string;
  action: "Add" | "Remove";
  busy: boolean;
  onClick: () => void;
}) {
  return (
    <li className="flex items-center gap-2 text-sm">
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{name}</span>
        {status && <span className="block text-xs text-muted-foreground">{status}</span>}
      </span>
      <Button
        size="sm"
        variant={action === "Add" ? "secondary" : "ghost"}
        disabled={busy}
        aria-label={`${action} ${name}`}
        onClick={onClick}
      >
        {action}
      </Button>
    </li>
  );
}

export function BotsButton({ call, disabled }: { call: Call; disabled: boolean }) {
  const ws = useConnection((s) => s.ws);
  const mine = useBots();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inCall = new Set(call.bots.map((b) => b.userId.toString()));
  const available = mine.data?.filter((b) => !inCall.has(b.id)) ?? [];
  if (call.bots.length === 0 && available.length === 0) return null;

  const change = async (botId: bigint, present: boolean) => {
    if (!ws || busy) return;
    setBusy(true);
    setError(null);
    try {
      await setCallBot(ws, call.id, botId, present);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };

  return (
    <Popover onOpenChange={() => setError(null)}>
      <PopoverTrigger asChild>
        <Button
          size="icon-lg"
          variant="secondary"
          aria-label="Bots in this call"
          title="Bots in this call"
          disabled={disabled}
          className={cn("rounded-xl max-sm:size-8", call.bots.length > 0 && "text-brand-text")}
        >
          <BotIcon className="size-[18px]" />
        </Button>
      </PopoverTrigger>
      <PopoverContent side="top" className="w-72 space-y-3" aria-label="Bots in this call">
        <div>
          <p className="text-sm font-semibold">Bots</p>
          <p className="text-xs text-muted-foreground">
            A bot can hear and speak in this call. It can't read the chat.
          </p>
        </div>
        <ul className="space-y-2">
          {call.bots.map((b) => (
            <BotRow
              key={b.userId.toString()}
              name={b.name}
              status={
                call.participantIds.includes(b.userId) ? "In the call" : "Waiting for the bot"
              }
              action="Remove"
              busy={busy}
              onClick={() => void change(b.userId, false)}
            />
          ))}
          {available.map((b) => (
            <BotRow
              key={b.id}
              name={b.name}
              action="Add"
              busy={busy}
              onClick={() => void change(BigInt(b.id), true)}
            />
          ))}
        </ul>
        {error && (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}
