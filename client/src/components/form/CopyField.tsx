import { Check, Copy } from "lucide-react";
import { useState } from "react";

import { Button } from "../ui/button";
import { Input } from "./TextField";

export function CopyField({
  label,
  value,
  noun,
  className,
}: {
  label: string;
  value: string;
  noun: string;
  className?: string;
}) {
  const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");
  const onCopy = () => {
    if (!globalThis.isSecureContext || !(navigator as Partial<Navigator>).clipboard) {
      setCopy("failed");
      return;
    }
    void navigator.clipboard.writeText(value).then(
      () => setCopy("copied"),
      () => setCopy("failed"),
    );
  };
  return (
    <>
      <div className="flex gap-2">
        <Input
          aria-label={label}
          value={value}
          readOnly
          className={className}
          onFocus={(e) => e.currentTarget.select()}
        />
        <Button onClick={onCopy}>
          {copy === "copied" ? <Check size={16} /> : <Copy size={16} />}
          {copy === "copied" ? "Copied" : "Copy"}
        </Button>
      </div>
      {copy === "failed" && (
        <p role="status" className="text-xs text-muted-foreground">
          Couldn't copy. Select the {noun} and copy it yourself.
        </p>
      )}
    </>
  );
}
