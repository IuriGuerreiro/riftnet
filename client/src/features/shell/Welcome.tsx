import { useState } from "react";

import { CreateServerDialog } from "@/features/servers/ServerDialogs";
import { useChat } from "@/stores/chat";
import { useUi } from "@/stores/ui";

export function Welcome({ onOpenNav }: { onOpenNav: () => void }) {
  const showFriends = useUi((s) => s.showFriends);
  const hasChats = useChat((s) => s.conversations.length > 0);
  const [creating, setCreating] = useState(false);
  return (
    <div className="m-auto max-w-sm p-8 text-center">
      <h2 className="font-display text-lg font-semibold">Welcome to Riftnet</h2>
      <p className="mt-2 text-sm text-muted-foreground">
        {hasChats
          ? "Pick a chat from the sidebar, or add a friend to start something new."
          : "Add a friend or make a server to start talking."}
      </p>
      <div className="mt-4 flex justify-center gap-2">
        <button
          type="button"
          onClick={() => {
            showFriends();
            onOpenNav();
          }}
          className="h-9 rounded-lg bg-brand-fill px-4 text-sm font-semibold text-white hover:bg-brand-fill/85"
        >
          Add a friend
        </button>
        <button
          type="button"
          onClick={() => setCreating(true)}
          className="h-9 rounded-lg bg-surface-3 px-4 text-sm font-medium hover:bg-surface-4"
        >
          Add a server
        </button>
      </div>
      {creating && <CreateServerDialog onClose={() => setCreating(false)} />}
    </div>
  );
}
