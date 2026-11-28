import { WifiOff } from "lucide-react";

import { useConnection } from "@/stores/connection";

export function ConnectionBanner() {
  const { status, user, connect } = useConnection();
  if (status === "online" || (status === "connecting" && !user)) return null;
  return (
    <div
      role="status"
      className="flex h-9 shrink-0 items-center justify-center gap-3 bg-warning px-4 text-xs font-medium text-ink"
    >
      <WifiOff className="size-4" />
      {status === "offline"
        ? "You're offline. Reconnect to get new messages."
        : "Connection lost. Reconnecting…"}
      {status === "offline" && (
        <button
          type="button"
          className="rounded-md bg-ink/15 px-2 py-1 font-semibold"
          onClick={() => void connect()}
        >
          Reconnect
        </button>
      )}
    </div>
  );
}
