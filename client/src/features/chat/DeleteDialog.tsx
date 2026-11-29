import { Avatar } from "@/components/Avatar";
import { Markdown } from "@/components/Markdown";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
    <Dialog open={message !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Delete message</DialogTitle>
          <DialogDescription>Are you sure? This can't be undone.</DialogDescription>
        </DialogHeader>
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
        <DialogFooter>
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
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
