import { cn } from "@/lib/utils";

import { Avatar } from "./Avatar";
import { StatusDot } from "./StatusDot";

export function AvatarWithStatus({
  userId,
  size = "sm",
  ringClass = "border-surface-1",
}: {
  userId: bigint | string | undefined;
  size?: "xs" | "sm" | "md";
  ringClass?: string;
}) {
  return (
    <span className="relative inline-flex shrink-0">
      <Avatar userId={userId} size={size} />
      <StatusDot
        userId={userId}
        className={cn("absolute -bottom-0.5 -right-0.5 size-3.5! border-[3px]", ringClass)}
      />
    </span>
  );
}
