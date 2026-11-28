import { isGroup, useChat } from "../../stores/chat";
import { useConnection } from "../../stores/connection";
import { useUi } from "../../stores/ui";
import { MemberList } from "../members/MemberList";
import { useNameFor } from "../session/useRealtime";
import { otherMember } from "../sidebar/conversation";
import { ChatComposer } from "./ChatComposer";
import { ChatHeader } from "./ChatHeader";
import { ChatIntro } from "./ChatIntro";
import { MessageList } from "./MessageList";

export function ChatPane() {
  const me = useConnection((state) => state.user);
  const selected = useChat((state) => state.conversations.find((c) => c.id === state.selected));
  const error = useChat((state) => state.error);
  const membersOpen = useUi((s) => s.membersOpen);
  const nameFor = useNameFor();

  if (!selected) {
    return (
      <section className="flex flex-1 items-center justify-center p-8 text-center text-sm text-muted-foreground">
        Select a conversation, or start a direct message or group.
      </section>
    );
  }

  const group = isGroup(selected);
  const placeholder = group
    ? `Message #${selected.name}`
    : `Message @${nameFor(otherMember(selected, me?.id)?.id)}`;

  return (
    <div className="flex min-w-0 flex-1">
      <section className="flex min-w-0 flex-1 flex-col">
        <ChatHeader conversation={selected} />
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
        <ChatComposer
          key={selected.id.toString()}
          conversation={selected}
          placeholder={placeholder}
        />
      </section>
      {group && membersOpen && <MemberList group={selected} />}
    </div>
  );
}
