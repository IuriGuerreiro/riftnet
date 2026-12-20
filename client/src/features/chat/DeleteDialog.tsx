import { Avatar } from "@/components/Avatar";
import { Button, Modal } from "@/components/form";
import { Markdown } from "@/components/Markdown";
import { useNameFor } from "@/features/session/useRealtime";
import { formatStamp, snowflakeTime } from "@/lib/time";
import type { ChatMessage } from "@/stores/chat";

export function DeleteDialog({
  message,
  onConfirm,
  onClose,
}: {
  message: ChatMessage | null;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const nameFor = useNameFor();
  return (
    <Modal
      open={message !== null}
      title="Delete message"
      description="Are you sure? This can't be undone."
      className="max-h-none overflow-y-visible bg-background sm:max-w-md"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            autoFocus
            onClick={() => {
              onConfirm();
              onClose();
            }}
          >
            Delete
          </Button>
        </>
      }
    >
      {message && (
        <div className="flex gap-3 rounded-lg border border-border bg-surface-1 p-3">
          <Avatar userId={message.authorId} />
          <div className="min-w-0 text-sm">
            <p className="font-semibold">
              {nameFor(message.authorId)}{" "}
              <span className="text-xs font-normal text-muted-foreground">
                {formatStamp(snowflakeTime(message.id))}
              </span>
            </p>
            <div className="line-clamp-4 text-foreground/85">
              {message.text ? <Markdown text={message.text} /> : <i>Attachment</i>}
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
