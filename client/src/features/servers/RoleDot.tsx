import type { ServerRole } from "../../api/server-roles";
import { roleColor } from "./permissions";

export function RoleDot({ role }: { role: Pick<ServerRole, "color"> }) {
  return (
    <span
      aria-hidden
      className="size-2.5 shrink-0 rounded-full bg-muted-foreground/50"
      style={{ backgroundColor: roleColor(role) }}
    />
  );
}
