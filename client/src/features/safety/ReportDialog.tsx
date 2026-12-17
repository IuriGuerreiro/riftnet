import { useState } from "react";

import { http } from "@/api/http";
import type { ReportReason } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { nameOf, useProfile } from "@/stores/profiles";
import { type ReportTarget, useIsBlocked, useSafety } from "@/stores/safety";

const REASONS: { value: ReportReason; label: string; hint: string }[] = [
  { value: "spam", label: "Spam", hint: "Ads, scams or repeated junk" },
  { value: "harassment", label: "Harassment", hint: "Threats, insults or unwanted contact" },
  { value: "other", label: "Something else", hint: "Tell us in the note below" },
];

const MAX_NOTE = 1000;

export function ReportDialogHost() {
  const target = useSafety((s) => s.reporting);
  const close = useSafety((s) => s.closeReport);
  if (!target) return null;
  return (
    <ReportDialog
      key={`${target.userId}:${target.messageId ?? ""}`}
      target={target}
      onClose={close}
    />
  );
}

function ReportDialog({ target, onClose }: { target: ReportTarget; onClose: () => void }) {
  const profile = useProfile(target.userId);
  const alreadyBlocked = useIsBlocked(target.userId);
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState("");
  const [block, setBlock] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const name = nameOf(profile);

  async function submit() {
    if (!reason) return;
    setSending(true);
    const body = {
      user_id: target.userId,
      conversation_id: target.conversationId?.toString(),
      message_id: target.messageId?.toString(),
      reason,
      note: note.trim(),
      block: block && !alreadyBlocked,
    };
    await http<undefined>("/reports", { method: "POST", body }).then(
      () => setSent(true),
      (e: unknown) => setError((e as Error).message),
    );
    setSending(false);
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        {sent ? (
          <>
            <DialogHeader>
              <DialogTitle>Thanks for telling us</DialogTitle>
              <DialogDescription>
                We got your report. {name} won't know you sent it.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="default" onClick={onClose}>
                Done
              </Button>
            </DialogFooter>
          </>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
            className="grid gap-4"
          >
            <DialogHeader>
              <DialogTitle>Report {target.messageId ? `a message from ${name}` : name}</DialogTitle>
              <DialogDescription>{name} won't know you reported them.</DialogDescription>
            </DialogHeader>

            <fieldset className="grid gap-1.5">
              <legend className="mb-1.5 text-xs font-semibold text-muted-foreground">
                What's wrong?
              </legend>
              {REASONS.map((r) => (
                <label
                  key={r.value}
                  className={cn(
                    "flex cursor-pointer items-start gap-2.5 rounded-lg border border-border px-3 py-2 text-sm hover:bg-surface-2 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand",
                    reason === r.value && "border-brand bg-surface-2",
                  )}
                >
                  <input
                    type="radio"
                    name="reason"
                    value={r.value}
                    checked={reason === r.value}
                    onChange={() => setReason(r.value)}
                    className="mt-1 accent-[var(--brand-fill)]"
                  />
                  <span>
                    <span className="block font-medium">{r.label}</span>
                    <span className="block text-xs text-muted-foreground">{r.hint}</span>
                  </span>
                </label>
              ))}
            </fieldset>

            <label className="grid gap-1.5 text-xs font-semibold text-muted-foreground">
              Note (optional)
              <textarea
                value={note}
                maxLength={MAX_NOTE}
                onChange={(e) => setNote(e.target.value)}
                rows={3}
                placeholder="Anything that helps us understand"
                className="resize-none rounded-lg border border-border bg-surface-1 px-3 py-2 text-sm font-normal text-foreground outline-none focus-visible:ring-2 focus-visible:ring-brand"
              />
            </label>

            {!alreadyBlocked && (
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={block} onCheckedChange={(v) => setBlock(v === true)} />
                Also block {name}
              </label>
            )}

            {error && (
              <p role="alert" className="text-xs text-destructive">
                {error}
              </p>
            )}

            <DialogFooter>
              <Button type="button" variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" variant="destructive" disabled={!reason || sending}>
                {sending ? "Sending…" : "Send report"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
