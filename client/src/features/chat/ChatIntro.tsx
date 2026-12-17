import { Users } from "lucide-react";

import { Avatar } from "../../components/Avatar";
import type { Conversation } from "../../gen/v1/conversations_pb";
import { isGroup } from "../../stores/chat";
import { useConnection } from "../../stores/connection";
import { useNameFor } from "../session/useRealtime";
import { otherMember } from "../sidebar/conversation";

export function ChatIntro({ conversation: c }: { conversation: Conversation }) {
  const me = useConnection((s) => s.user);
  const nameFor = useNameFor();
  if (isGroup(c)) {
    return (
      <div className="space-y-2 rounded-2xl border border-border bg-surface-1 p-5 sm:p-6">
        <span className="grid size-16 place-items-center rounded-[30%] bg-brand/10 ring-1 ring-brand/20 ring-inset">
          <Users className="size-8 text-brand-text" />
        </span>
        <h2 className="font-display break-words text-2xl font-bold tracking-tight sm:text-3xl">
          Welcome to {c.name}
        </h2>
        <p className="text-muted-foreground">This is the start of the {c.name} group.</p>
      </div>
    );
  }
  const other = otherMember(c, me?.id);
  return (
    <div className="space-y-2 rounded-2xl border border-border bg-surface-1 p-5 sm:p-6">
      <span className="block [&>*]:size-20! [&>*]:text-3xl">
        <Avatar userId={other?.id} size="lg" />
      </span>
      <h2 className="font-display break-words text-2xl font-bold tracking-tight sm:text-3xl">
        {nameFor(other?.id)}
      </h2>
      <p className="text-muted-foreground">
        This is the beginning of your direct message history with{" "}
        <strong className="text-foreground">{nameFor(other?.id)}</strong>.
      </p>
    </div>
  );
}
