import { TriangleAlert } from "lucide-react";
import { AlertDialog } from "radix-ui";
import type { ReactNode } from "react";

import { Button } from "./ui/button";

export function SafetyWarning({
  title,
  description,
  children,
  action,
  onConfirm,
  onClose,
  trigger,
}: {
  title: string;
  description: string;
  children: ReactNode;
  action: ReactNode;
  onConfirm: () => void;
  onClose: () => void;
  trigger: HTMLElement;
}) {
  return (
    <AlertDialog.Root defaultOpen onOpenChange={(open) => !open && onClose()}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-[110] bg-black/60 backdrop-blur-xs animate-in fade-in duration-150" />
        <AlertDialog.Content
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            trigger.focus({ preventScroll: true });
          }}
          className="fixed top-1/2 left-1/2 z-[110] flex max-h-[90dvh] w-[calc(100%-2rem)] max-w-md -translate-1/2 flex-col gap-4 overflow-y-auto rounded-xl border border-white/10 bg-popover p-6 text-foreground shadow-2xl outline-none animate-in fade-in zoom-in-95 duration-150"
        >
          <div className="flex items-center gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-warning/10 text-warning">
              <TriangleAlert className="size-5" />
            </span>
            <AlertDialog.Title className="font-display text-xl font-semibold">
              {title}
            </AlertDialog.Title>
          </div>
          <AlertDialog.Description asChild>
            <div className="space-y-4">
              <p className="text-sm leading-relaxed text-foreground/80">{description}</p>
              <div className="flex items-center gap-3 rounded-lg border border-border bg-surface-1 p-3 text-brand-text">
                {children}
              </div>
            </div>
          </AlertDialog.Description>
          <div className="mt-1 flex justify-end gap-2">
            <AlertDialog.Cancel asChild>
              <Button variant="ghost">Cancel</Button>
            </AlertDialog.Cancel>
            <AlertDialog.Action asChild>
              <Button onClick={onConfirm}>{action}</Button>
            </AlertDialog.Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
