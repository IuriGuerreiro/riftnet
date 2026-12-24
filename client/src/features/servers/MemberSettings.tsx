import { Check, Crown, Plus, UserMinus } from "lucide-react";
import { useState } from "react";

import { Button, ErrorText } from "@/components/form";
import { IconButton } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/stores/auth";

import {
  type ServerRole,
  setMemberRole,
  useServerMutation,
  useServerRoles,
} from "../../api/server-roles";
import { type ServerMember, type ServerSummary, useServerMembers } from "../../api/servers";
import { Avatar } from "../../components/Avatar";
import { can, canGive, heldRoles, outranks } from "./permissions";
import { RoleDot } from "./RoleDot";
import { RemoveMemberDialog } from "./ServerDialogs";

export function MemberSettings({ server }: { server: ServerSummary }) {
  const me = useAuth((state) => state.user?.id);
  const members = useServerMembers(server.id, "members");
  const roles = useServerRoles(server.id);
  const [removing, setRemoving] = useState<{ member: ServerMember; action: "kick" | "ban" }>();
  const assign = useServerMutation(
    server.id,
    ({ member, role, on }: { member: ServerMember; role: ServerRole; on: boolean }) =>
      setMemberRole(server.id, member.id, role.id, on),
  );
  const allRoles = roles.data ?? [];
  const givable = allRoles.filter((role) => canGive(server, role));

  return (
    <div className="space-y-3">
      {(members.isPending || roles.isPending) && (
        <p className="text-sm text-muted-foreground">Loading…</p>
      )}
      <ErrorText error={members.error ?? roles.error ?? assign.error} />
      <ul className="divide-y divide-border">
        {members.data?.map((member) => {
          const below = outranks(server, member, roles.data);
          const ownRoles = server.is_owner && member.id === me;
          return (
            <li key={member.id} className="flex items-center gap-3 py-2.5">
              <Avatar userId={member.id} />
              <div className="min-w-0 flex-1 space-y-1">
                <p className="flex items-center gap-1 text-sm font-medium">
                  <span className="truncate">{member.name}</span>
                  {member.is_owner && (
                    <Crown aria-label="Owner" className="size-3 shrink-0 text-warning/80" />
                  )}
                </p>
                <ul className="flex flex-wrap gap-1" aria-label={`${member.name}'s roles`}>
                  {heldRoles(member, allRoles).map((role) => (
                    <li
                      key={role.id}
                      className="flex max-w-40 items-center gap-1.5 rounded-full bg-surface-2 px-2 py-0.5 text-xs"
                    >
                      <RoleDot role={role} />
                      <span className="truncate">{role.name}</span>
                    </li>
                  ))}
                </ul>
              </div>
              {(below || ownRoles) && givable.length > 0 && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      size="sm"
                      variant="secondary"
                      aria-label={`Edit ${member.name}'s roles`}
                    >
                      <Plus /> Roles
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-52">
                    {givable.map((role) => {
                      const has = member.role_ids.includes(role.id);
                      return (
                        <DropdownMenuItem
                          key={role.id}
                          role="menuitemcheckbox"
                          aria-checked={has}
                          disabled={assign.isPending}
                          onSelect={(event) => {
                            event.preventDefault();
                            assign.mutate({ member, role, on: !has });
                          }}
                        >
                          <RoleDot role={role} />
                          <span className="min-w-0 flex-1 truncate">{role.name}</span>
                          {has && <Check />}
                        </DropdownMenuItem>
                      );
                    })}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              {below && (can(server, "kick") || can(server, "ban")) && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <IconButton
                      label={`Remove ${member.name}`}
                      className="grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-surface-2 hover:text-destructive"
                    >
                      <UserMinus className="size-4" />
                    </IconButton>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {(["kick", "ban"] as const)
                      .filter((action) => can(server, action))
                      .map((action) => (
                        <DropdownMenuItem
                          key={action}
                          variant="destructive"
                          onSelect={() => setRemoving({ member, action })}
                        >
                          {action === "kick" ? "Kick" : "Ban"}
                        </DropdownMenuItem>
                      ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </li>
          );
        })}
      </ul>
      {members.hasNextPage && (
        <Button
          variant="ghost"
          disabled={members.isFetching}
          onClick={() => void members.fetchNextPage()}
        >
          Load more
        </Button>
      )}
      {removing && (
        <RemoveMemberDialog
          serverId={server.id}
          {...removing}
          onClose={() => setRemoving(undefined)}
        />
      )}
    </div>
  );
}
