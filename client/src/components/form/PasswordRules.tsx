import { PASSWORD_RULES } from "@adept/client-core/schemas/auth";
import { Check } from "lucide-react";

import { cn } from "@/lib/utils";

export function PasswordRules({ password }: { password: string }) {
  return (
    <ul aria-label="Password rules" className="flex flex-wrap gap-1.5">
      {PASSWORD_RULES.map((r) => {
        const ok = r.test(password);
        return (
          <li
            key={r.label}
            className={cn(
              "flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]",
              ok
                ? "border-success/30 bg-success/10 text-success"
                : "border-border text-muted-foreground",
            )}
          >
            {ok ? <Check className="size-3" /> : <span aria-hidden>·</span>}
            {r.label}
            <span className="sr-only">{ok ? "(met)" : "(not met)"}</span>
          </li>
        );
      })}
    </ul>
  );
}
