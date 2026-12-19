import { useState } from "react";

import { Button, Input, Modal } from "@/components/form";

import { useChat } from "../../stores/chat";
import { useConnection } from "../../stores/connection";
import { useUi } from "../../stores/ui";

export type NewConversation = "dm" | "group";

export function NewConversationDialog({
  kind,
  onClose,
}: {
  kind: NewConversation;
  onClose: () => void;
}) {
  const ws = useConnection((s) => s.ws);
  const openDm = useChat((s) => s.openDm);
  const createGroup = useChat((s) => s.createGroup);
  const showChat = useUi((s) => s.showChat);
  const [name, setName] = useState("");
  const [members, setMembers] = useState("");
  const group = kind === "group";
  const list = members
    .split(",")
    .map((u) => u.trim().replace(/^@/, ""))
    .filter(Boolean);
  const ok = !!ws && !!name.trim() && (!group || (list.length > 0 && list.length <= 4));
  return (
    <Modal
      open
      title={group ? "Create group" : "New message"}
      onClose={onClose}
      footer={
        <Button type="submit" form={`new-${kind}`} disabled={!ok}>
          {group ? "Create group" : "Start conversation"}
        </Button>
      }
    >
      <form
        id={`new-${kind}`}
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!ok) return;
          if (group) void createGroup(ws, name.trim(), list);
          else void openDm(ws, name.trim().replace(/^@/, ""));
          showChat();
          onClose();
        }}
      >
        <Input
          autoFocus
          label={group ? "Group name" : "Username"}
          placeholder={group ? "Weekend plans" : "username"}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        {group && (
          <Input
            label="Members"
            placeholder="ana, bob"
            hint="Up to 4 usernames, separated by commas."
            error={list.length > 4 ? "Groups can have at most 5 people, including you." : undefined}
            value={members}
            onChange={(e) => setMembers(e.target.value)}
          />
        )}
      </form>
    </Modal>
  );
}
