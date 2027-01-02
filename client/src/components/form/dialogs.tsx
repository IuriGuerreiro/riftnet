import { type ReactNode, useId, useState } from "react";

import { Button } from "../ui/button";
import { Modal } from "./Modal";
import { Input } from "./TextField";

interface DialogProps {
  open?: boolean;
  title: string;
  onClose: () => void;
  mutation?: { isPending: boolean; error: unknown };
}

const idle = { isPending: false, error: null };

export function ConfirmDialog({
  children,
  confirmLabel,
  mutation: { isPending: pending, error } = idle,
  onConfirm,
  ...dialog
}: DialogProps & {
  children: ReactNode;
  confirmLabel: string;
  onConfirm: () => void;
}) {
  return (
    <Modal
      open
      {...dialog}
      footer={
        <>
          <Button variant="ghost" onClick={dialog.onClose} disabled={pending}>
            Cancel
          </Button>
          <Button variant="destructive" autoFocus disabled={pending} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="text-sm text-muted-foreground">{children}</div>
      <ErrorText error={error} />
    </Modal>
  );
}

export function PromptDialog({
  label,
  initial = "",
  placeholder,
  maxLength,
  hint,
  allowEmpty = false,
  submitLabel,
  mutation: { isPending: pending, error } = idle,
  onSubmit,
  ...dialog
}: DialogProps & {
  label: string;
  initial?: string;
  placeholder?: string;
  maxLength?: number;
  hint?: string;
  allowEmpty?: boolean;
  submitLabel: string;
  onSubmit: (value: string) => void;
}) {
  const [value, setValue] = useState(initial);
  const formId = useId();
  const ready = !pending && (allowEmpty || !!value.trim());
  return (
    <Modal
      open
      {...dialog}
      footer={
        <>
          <Button variant="ghost" disabled={pending} onClick={dialog.onClose}>
            Cancel
          </Button>
          <Button type="submit" form={formId} disabled={!ready}>
            {pending ? "Saving…" : submitLabel}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) onSubmit(value.trim());
        }}
      >
        <Input
          disabled={pending}
          autoFocus
          label={label}
          value={value}
          placeholder={placeholder}
          maxLength={maxLength}
          hint={hint}
          onChange={(e) => setValue(e.target.value)}
        />
        <ErrorText error={error} />
      </form>
    </Modal>
  );
}

export function ErrorText({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p role="alert" className="text-sm text-destructive">
      {error instanceof Error
        ? error.message
        : typeof error === "string"
          ? error
          : "Something went wrong"}
    </p>
  );
}
