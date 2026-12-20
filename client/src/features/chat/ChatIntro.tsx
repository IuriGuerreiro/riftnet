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
      <div className="space-y-2">
        <span className="grid size-16 place-items-center rounded-[30%] bg-surface-2 ring-1 ring-white/[0.06] ring-inset">
          <Users className="size-8 text-foreground" />
        </span>
        <h2 className="font-display text-3xl font-bold">Welcome to {c.name}</h2>
        <p className="text-muted-foreground">This is the start of the {c.name} group.</p>
      </div>
    );
  }
  const other = otherMember(c, me?.id);
  return (
    <div className="space-y-2">
      <span className="block [&>*]:size-20! [&>*]:text-3xl">
        <Avatar userId={other?.id} size="lg" />
      </span>
      <h2 className="font-display text-3xl font-bold">{nameFor(other?.id)}</h2>
      <p className="text-muted-foreground">
        This is the beginning of your direct message history with{" "}
        <strong className="text-foreground">{nameFor(other?.id)}</strong>.
      </p>
    </div>
  );
}
