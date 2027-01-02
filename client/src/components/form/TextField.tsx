import { type ComponentProps, createElement, useId } from "react";

import { cn } from "@/lib/utils";

import { Field } from "./Field";

export const fieldClass =
  "w-full min-w-0 rounded-lg border border-input bg-surface-1 px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/70 outline-none transition-[color,box-shadow] focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/40 disabled:opacity-50 aria-invalid:border-destructive";

type FieldExtras = Pick<ComponentProps<typeof Field>, "label" | "error" | "hint">;

function textField<T extends "input" | "textarea">(tag: T, style: string) {
  return function TextField({
    label,
    error,
    hint,
    id,
    className,
    ...props
  }: ComponentProps<T> & FieldExtras) {
    const auto = useId();
    const fieldId = id ?? auto;
    const describedBy = error ? `${fieldId}-error` : hint ? `${fieldId}-hint` : undefined;
    return (
      <Field id={fieldId} label={label} error={error} hint={hint} className="w-full">
        {createElement(tag, {
          id: fieldId,
          "aria-invalid": !!error || undefined,
          "aria-describedby": describedBy,
          ...props,
          className: cn(fieldClass, style, className),
        })}
      </Field>
    );
  };
}

export const Input = textField("input", "h-9 py-1");
export const Textarea = textField("textarea", "resize-none");
