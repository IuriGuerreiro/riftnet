import { MessageSquare, X } from "lucide-react";

import { Button } from "@/components/ui/button";

import { isGroup, useChat } from "../../stores/chat";
import { useConnection } from "../../stores/connection";
import { useUi } from "../../stores/ui";
import { DmProfilePanel } from "../people/DmProfilePanel";
import { PeoplePanel } from "../people/PeoplePanel";
import { useNameFor } from "../session/useRealtime";
import { otherMember } from "../sidebar/conversation";
import { ChatComposer } from "./ChatComposer";
import { ChatHeader } from "./ChatHeader";
import { ChatIntro } from "./ChatIntro";
import { MessageList } from "./MessageList";
import { RetryAllBar } from "./RetryAllBar";

export function ChatPane({ inCall = false }: { inCall?: boolean }) {
  const me = useConnection((state) => state.user);
  const selected = useChat((state) => state.conversations.find((c) => c.id === state.selected));
  const error = useChat((state) => state.error);
  const membersOpen = useUi((s) => s.membersOpen);
  const nameFor = useNameFor();
  const setCallView = useUi((s) => s.setCallView);

  if (!selected) {
    return (
      <section className="flex flex-1 items-center justify-center p-8 text-center text-sm text-muted-foreground">
        Select a conversation, or start a direct message or group.
      </section>
    );
  }

  const group = isGroup(selected);
  const other = group ? undefined : otherMember(selected, me?.id);
  const placeholder = group
    ? `Message #${selected.name}`
    : `Message @${nameFor(otherMember(selected, me?.id)?.id)}`;

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <section className="flex min-w-0 flex-1 flex-col">
        {inCall ? (
          <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border px-3 max-[1120px]:hidden">
            <MessageSquare className="size-4 text-muted-foreground" />
            <h2 className="flex-1 text-sm font-semibold">Call chat</h2>
            <Button
              aria-label="Close chat"
              title="Close chat"
              variant="ghost"
              size="icon-sm"
              onClick={() => setCallView("full")}
            >
              <X />
            </Button>
          </header>
        ) : (
          <ChatHeader conversation={selected} />
        )}
        {error && (
          <div
            role="alert"
            className="flex items-center gap-2 bg-destructive/15 px-4 py-2 text-sm text-destructive"
          >
            <span className="flex-1">{error}</span>
          </div>
        )}
        <MessageList
          conversationId={selected.id}
          myId={me?.id}
          intro={<ChatIntro conversation={selected} />}
        />
        <RetryAllBar conversationId={selected.id} />
        <ChatComposer
          key={selected.id.toString()}
          conversation={selected}
          placeholder={placeholder}
        />
      </section>
      {!inCall &&
        membersOpen &&
        (group ? (
          <PeoplePanel
            people={selected.members.map((m) => ({ id: m.id.toString(), name: nameFor(m.id) }))}
          />
        ) : (
          other && <DmProfilePanel userId={other.id.toString()} conversationId={selected.id} />
        ))}
    </div>
  );
}
