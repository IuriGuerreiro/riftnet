import { useMutation } from "@tanstack/react-query";
import { useId, useState } from "react";

import { Button, ErrorText, Input, Modal } from "@/components/form";

import { useActivity } from "../../stores/activity";
import { useConnection } from "../../stores/connection";

export function ActivityDialog({ onClose }: { onClose: () => void }) {
  const ws = useConnection((s) => s.ws);
  const { published, publish } = useActivity();
  const shared = published?.ws === ws ? published.label : "";
  const [label, setLabel] = useState(shared);
  const formId = useId();
  const save = useMutation({
    networkMode: "always",
    mutationFn: ({ client, next }: { client: NonNullable<typeof ws>; next: string }) =>
      publish(client, next),
    onSuccess: onClose,
  });
  const busy = save.isPending;
  const submit = (next: string) => {
    if (ws && !busy) save.mutate({ client: ws, next });
  };

  return (
    <Modal
      open
      title="Set activity"
      onClose={onClose}
      footer={
        <>
          {shared && (
            <Button
              variant="ghost"
              className="mr-auto text-danger"
              disabled={!ws || busy}
              onClick={() => submit("")}
            >
              Stop sharing
            </Button>
          )}
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" form={formId} disabled={!ws || busy || !label.trim()}>
            {shared ? "Update" : "Share"}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (label.trim()) submit(label.trim());
        }}
      >
        <Input
          autoFocus
          label="What are you playing?"
          value={label}
          maxLength={100}
          placeholder="e.g. Minecraft"
          disabled={busy}
          onChange={(e) => setLabel(e.target.value)}
          hint="Only your friends can see this. It changes to Streaming while you share your screen."
        />
        <ErrorText error={save.error} />
      </form>
    </Modal>
  );
}
