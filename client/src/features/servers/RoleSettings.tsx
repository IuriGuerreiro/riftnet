import { ChevronDown, ChevronUp, Plus } from "lucide-react";
import { type SubmitEvent, useState } from "react";

import { Button, ConfirmDialog, ErrorText, Input } from "@/components/form";
import { IconButton } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";

import {
  createRole,
  deleteRole,
  orderRoles,
  type RoleDraft,
  type ServerRole,
  updateRole,
  useServerMutation,
  useServerRoles,
} from "../../api/server-roles";
import type { ServerSummary } from "../../api/servers";
import { can, PERMISSIONS } from "./permissions";
import { RoleDot } from "./RoleDot";

const NEW_ROLE: RoleDraft = { name: "New role", color: 0x8b45ff, permissions: [] };

export function RoleSettings({ server }: { server: ServerSummary }) {
  const roles = useServerRoles(server.id);
  const [selectedId, setSelectedId] = useState<string>();
  const create = useServerMutation(server.id, () => createRole(server.id, NEW_ROLE));
  const reorder = useServerMutation(server.id, (ids: string[]) => orderRoles(server.id, ids));

  if (!roles.data)
    return roles.isPending ? (
      <p className="text-sm text-muted-foreground">Loading…</p>
    ) : (
      <div className="space-y-3">
        <ErrorText error={roles.error} />
        <Button variant="ghost" onClick={() => void roles.refetch()}>
          Retry
        </Button>
      </div>
    );

  const selected = roles.data.find((role) => role.id === selectedId) ?? roles.data[0];
  const custom = roles.data.filter((role) => role.kind === "custom");
  const move = (role: ServerRole, by: -1 | 1) => {
    const ids = custom.map((item) => item.id);
    const from = ids.indexOf(role.id);
    ids.splice(from, 1);
    ids.splice(from + by, 0, role.id);
    reorder.mutate(ids);
  };
  const canMove = (role: ServerRole, by: -1 | 1) => {
    const neighbour = custom[custom.indexOf(role) + by];
    return (
      neighbour !== undefined &&
      role.position < server.rank &&
      neighbour.position < server.rank &&
      !reorder.isPending
    );
  };

  return (
    <div className="grid gap-6 md:grid-cols-[220px_minmax(0,1fr)]">
      <div className="space-y-3">
        <Button
          size="sm"
          variant="secondary"
          className="w-full"
          disabled={create.isPending || server.rank === 0}
          onClick={() => create.mutate(undefined, { onSuccess: (role) => setSelectedId(role.id) })}
        >
          <Plus /> Create role
        </Button>
        <ErrorText error={create.error ?? reorder.error} />
        <ul className="space-y-0.5">
          {roles.data.map((role) => (
            <li key={role.id} className="group/role flex items-center gap-0.5">
              <button
                type="button"
                aria-current={role.id === selected?.id ? "true" : undefined}
                onClick={() => setSelectedId(role.id)}
                className={cn(
                  "flex h-8 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-left text-sm",
                  role.id === selected?.id
                    ? "bg-accent font-medium"
                    : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                )}
              >
                <RoleDot role={role} />
                <span className="truncate">{role.name}</span>
              </button>
              {role.kind === "custom" &&
                ([-1, 1] as const).map((by) => (
                  <IconButton
                    key={by}
                    label={`Move ${role.name} ${by < 0 ? "up" : "down"}`}
                    disabled={!canMove(role, by)}
                    onClick={() => move(role, by)}
                    className="grid size-6 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-25"
                  >
                    {by < 0 ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
                  </IconButton>
                ))}
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">
          Higher roles outrank lower ones. You can only change roles below your own.
        </p>
      </div>
      {selected && (
        <RoleEditor
          key={`${selected.id}:${JSON.stringify(selected)}`}
          server={server}
          role={selected}
        />
      )}
    </div>
  );
}

function RoleEditor({ server, role }: { server: ServerSummary; role: ServerRole }) {
  const [draft, setDraft] = useState<RoleDraft>({
    name: role.name,
    color: role.color,
    permissions: role.permissions,
  });
  const [deleting, setDeleting] = useState(false);
  const save = useServerMutation(server.id, (changes: Partial<RoleDraft>) =>
    updateRole(server.id, role.id, changes),
  );
  const remove = useServerMutation(server.id, () => deleteRole(server.id, role.id));
  const editable = role.kind !== "admin" && role.position < server.rank;
  const custom = role.kind === "custom";
  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    save.mutate(
      custom ? { ...draft, name: draft.name.trim() } : { permissions: draft.permissions },
    );
  };

  return (
    <form onSubmit={submit} className="min-w-0 space-y-5">
      {role.kind === "admin" && (
        <p className="text-sm text-muted-foreground">
          Admins can do everything and see every channel. Only the owner can make someone an admin.
        </p>
      )}
      {role.kind === "everyone" && (
        <p className="text-sm text-muted-foreground">
          Every member has these permissions, on top of any other role.
        </p>
      )}
      {custom && (
        <div className="flex items-end gap-2">
          <Input
            label="Role name"
            value={draft.name}
            maxLength={50}
            disabled={!editable}
            onChange={(event) => setDraft({ ...draft, name: event.target.value })}
          />
          <input
            type="color"
            aria-label="Role color"
            disabled={!editable}
            value={`#${draft.color.toString(16).padStart(6, "0")}`}
            onChange={(event) =>
              setDraft({ ...draft, color: Number.parseInt(event.target.value.slice(1), 16) })
            }
            className="h-9 w-12 shrink-0 cursor-pointer rounded-lg border border-border bg-transparent disabled:opacity-50"
          />
        </div>
      )}
      <fieldset className="space-y-3">
        <legend className="mb-2 text-[13px] font-medium text-muted-foreground">Permissions</legend>
        {PERMISSIONS.map(({ key, label, hint }) => (
          <label key={key} className="flex items-start gap-3 text-sm">
            <Checkbox
              className="mt-0.5"
              checked={draft.permissions.includes(key)}
              disabled={!editable || !can(server, key)}
              onCheckedChange={(on) =>
                setDraft({
                  ...draft,
                  permissions: on
                    ? [...draft.permissions, key]
                    : draft.permissions.filter((item) => item !== key),
                })
              }
            />
            <span>
              {label}
              <span className="block text-xs text-muted-foreground">{hint}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <ErrorText error={save.error} />
      {editable && (
        <div className="flex gap-2">
          <Button type="submit" disabled={save.isPending || !draft.name.trim()}>
            {save.isPending ? "Saving…" : "Save role"}
          </Button>
          {custom && (
            <Button
              variant="ghost"
              className="text-destructive"
              disabled={save.isPending}
              onClick={() => setDeleting(true)}
            >
              Delete role
            </Button>
          )}
        </div>
      )}
      {deleting && (
        <ConfirmDialog
          title={`Delete ${role.name}`}
          confirmLabel="Delete role"
          mutation={remove}
          onConfirm={() => remove.mutate(undefined, { onSuccess: () => setDeleting(false) })}
          onClose={() => setDeleting(false)}
        >
          Members lose this role and any channels only it could open.
        </ConfirmDialog>
      )}
    </form>
  );
}
