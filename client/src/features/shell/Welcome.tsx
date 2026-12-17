import { useState } from "react";

import { RiftnetMark } from "@/components/brand/RiftnetMark";
import { CreateServerDialog } from "@/features/servers/ServerDialogs";
import { useChat } from "@/stores/chat";
import { useUi } from "@/stores/ui";

export function Welcome({ onOpenNav }: { onOpenNav: () => void }) {
  const showFriends = useUi((s) => s.showFriends);
  const hasChats = useChat((s) => s.conversations.length > 0);
  const [creating, setCreating] = useState(false);
  return (
    <div className="workspace-welcome m-auto min-h-0 min-w-0 overflow-auto">
      <div className="workspace-welcome-mark" aria-hidden="true">
        <RiftnetMark className="size-8" />
      </div>
      <p className="workspace-kicker">Your workspace</p>
      <h2 className="font-display text-3xl font-semibold">Welcome to Riftnet</h2>
      <p className="mt-2 text-sm text-muted-foreground">
        {hasChats
          ? "Pick a chat from the sidebar, or add a friend to start something new."
          : "Add a friend or make a server to start talking."}
      </p>
      <div className="mt-6 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => {
            showFriends();
            onOpenNav();
          }}
          className="workspace-primary h-10 rounded-lg px-4 text-sm font-semibold"
        >
          Add a friend
        </button>
        <button
          type="button"
          onClick={() => setCreating(true)}
          className="h-10 rounded-lg border border-border bg-surface-3 px-4 text-sm font-medium hover:bg-surface-4"
        >
          Add a server
        </button>
      </div>
      {creating && <CreateServerDialog onClose={() => setCreating(false)} />}
    </div>
  );
}
