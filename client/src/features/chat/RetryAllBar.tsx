import { CircleAlert } from "lucide-react";
import { useState } from "react";

import { useChat } from "@/stores/chat";
import { useConnection } from "@/stores/connection";

export function RetryAllBar({ conversationId }: { conversationId: bigint }) {
  const ws = useConnection((s) => s.ws);
  const retryAll = useChat((s) => s.retryAll);
  const count = useChat(
    (s) => (s.messages[conversationId.toString()] ?? []).filter((m) => m.failed).length,
  );
  const [busy, setBusy] = useState(false);

  if (count < 2) return null;

  async function run() {
    if (!ws) return;
    setBusy(true);
    try {
      await retryAll(ws);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      role="status"
      className="mx-4 mb-1 flex items-center gap-2 rounded-lg bg-destructive/10 px-3 py-1.5 text-xs text-destructive"
    >
      <CircleAlert className="size-3.5" />
      <span className="flex-1">{count} messages failed to send.</span>
      <button
        type="button"
        disabled={!ws || busy}
        onClick={() => void run()}
        className="font-medium underline-offset-2 hover:underline disabled:opacity-50"
      >
        {busy ? "Retrying…" : "Retry all"}
      </button>
    </div>
  );
}
