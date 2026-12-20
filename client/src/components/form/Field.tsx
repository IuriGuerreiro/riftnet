import type { ReactNode } from "react";

import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export function Field({
  id,
  label,
  error,
  hint,
  liveHint,
  aside,
  children,
  className,
}: {
  id: string;
  label?: string;
  error?: string;
  hint?: ReactNode;
  liveHint?: boolean;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const heading = label && (
    <Label htmlFor={id} className="text-[13px] font-medium text-muted-foreground">
      {label}
    </Label>
  );
  return (
    <div className={cn("grid gap-2", className)}>
      {aside !== undefined ? (
        <div className="flex items-center justify-between">
          {heading}
          {aside}
        </div>
      ) : (
        heading
      )}
      {children}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : (
        hint !== undefined && (
          <p
            id={`${id}-hint`}
            aria-live={liveHint ? "polite" : undefined}
            className="text-xs text-muted-foreground"
          >
            {hint}
          </p>
        )
      )}
    </div>
  );
}
