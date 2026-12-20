import { Gamepad2, MonitorPlay } from "lucide-react";

import { cn } from "@/lib/utils";

import { useActivityOf } from "./helpers";

export function ActivityLine({
  userId,
  className,
}: {
  userId: string | bigint | undefined;
  className?: string;
}) {
  const a = useActivityOf(userId);
  if (!a?.label) return null;
  const Icon = a.streaming ? MonitorPlay : Gamepad2;
  return (
    <span
      className={cn("flex min-w-0 items-center gap-1 text-xs text-muted-foreground", className)}
    >
      <Icon className="size-3 shrink-0" />
      <span className="truncate">
        {a.streaming ? "Streaming" : "Playing"} {a.label}
      </span>
    </span>
  );
}
