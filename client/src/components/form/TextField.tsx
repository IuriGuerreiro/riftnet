import {
  type InputHTMLAttributes,
  type ReactNode,
  type Ref,
  type TextareaHTMLAttributes,
  useId,
} from "react";

import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export const fieldClass =
  "w-full min-w-0 rounded-lg border border-input bg-surface-1 px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/70 outline-none transition-[color,box-shadow] focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/40 disabled:opacity-50 aria-invalid:border-destructive";

interface FieldExtras {
  label?: string;
  error?: string;
  hint?: ReactNode;
}

function Field({
  id,
  label,
  error,
  hint,
  children,
}: FieldExtras & { id: string; children: ReactNode }) {
  return (
    <div className="grid w-full gap-2">
      {label && (
        <Label htmlFor={id} className="text-[13px] font-medium text-muted-foreground">
          {label}
        </Label>
      )}
      {children}
      {error ? (
        <p id={`${id}-msg`} role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-msg`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function Input({
  label,
  error,
  hint,
  id,
  className,
  ref,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & FieldExtras & { ref?: Ref<HTMLInputElement> }) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <Field id={fid} label={label} error={error} hint={hint}>
      <input
        id={fid}
        ref={ref}
        aria-invalid={!!error || undefined}
        aria-describedby={error || hint ? `${fid}-msg` : undefined}
        {...props}
        className={cn(fieldClass, "h-9 py-1", className)}
      />
    </Field>
  );
}

export function Textarea({
  label,
  error,
  hint,
  id,
  className,
  ref,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & FieldExtras & { ref?: Ref<HTMLTextAreaElement> }) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <Field id={fid} label={label} error={error} hint={hint}>
      <textarea
        id={fid}
        ref={ref}
        aria-invalid={!!error || undefined}
        aria-describedby={error || hint ? `${fid}-msg` : undefined}
        {...props}
        className={cn(fieldClass, "resize-none", className)}
      />
    </Field>
  );
}
