import { useNavigate } from "@tanstack/react-router";
import { type SubmitEvent, useId, useState } from "react";

import { Button, ConfirmDialog, ErrorText, Input, Modal } from "@/components/form";
import { Checkbox } from "@/components/ui/checkbox";

import { type ServerRole, useServerMutation, useServerRoles } from "../../api/server-roles";
import {
  type ChannelAccess,
  createChannel,
  deleteChannel,
  type ServerChannel,
  updateChannel,
} from "../../api/servers";
import { RoleDot } from "./RoleDot";

function withRole(list: string[], roleId: string, on: boolean) {
  const rest = list.filter((id) => id !== roleId);
  return on ? [...rest, roleId] : rest;
}

function existingRoles(access: ChannelAccess, roles: ServerRole[] | undefined): ChannelAccess {
  if (!roles) return access;
  const exists = (id: string) => roles.some((role) => role.id === id);
  return {
    view_role_ids: access.view_role_ids.filter(exists),
    post_role_ids: access.post_role_ids.filter(exists),
  };
}

export function ChannelDialog({
  serverId,
  categoryId,
  channel,
  onClose,
}: {
  serverId: string;
  channel?: ServerChannel;
  categoryId?: string;
  onClose: () => void;
}) {
  const navigate = useNavigate({ from: "/" });
  const formId = useId();
  const [name, setName] = useState(channel?.name ?? "");
  const [access, setAccess] = useState<ChannelAccess>({
    view_role_ids: channel?.view_role_ids ?? [serverId],
    post_role_ids: channel?.post_role_ids ?? [serverId],
  });
  const [deleting, setDeleting] = useState(false);
  const roles = useServerRoles(serverId);
  const save = useServerMutation(serverId, () => {
    const current = existingRoles(access, roles.data);
    return channel
      ? updateChannel(serverId, channel.id, name.trim(), current)
      : createChannel(serverId, name.trim(), current, categoryId);
  });
  const remove = useServerMutation(serverId, (channelId: string) =>
    deleteChannel(serverId, channelId),
  );
  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    if (save.isPending || !name.trim()) return;
    save.mutate(undefined, {
      onSuccess: (saved) => {
        if (!channel) void navigate({ search: { server: serverId, channel: saved.id } });
        onClose();
      },
    });
  };

  if (channel && deleting)
    return (
      <ConfirmDialog
        title={`Delete #${channel.name}`}
        confirmLabel="Delete channel"
        mutation={remove}
        onConfirm={() => remove.mutate(channel.id, { onSuccess: onClose })}
        onClose={() => setDeleting(false)}
      >
        Nobody will be able to read its messages again. This can't be undone.
      </ConfirmDialog>
    );

  return (
    <Modal
      open
      title={channel ? "Edit channel" : "Create channel"}
      onClose={onClose}
      footer={
        <>
          {channel && (
            <Button
              variant="ghost"
              className="text-destructive sm:mr-auto"
              disabled={save.isPending}
              onClick={() => setDeleting(true)}
            >
              Delete channel
            </Button>
          )}
          <Button variant="ghost" disabled={save.isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={formId} disabled={save.isPending || !name.trim()}>
            {save.isPending ? "Saving…" : channel ? "Save" : "Create channel"}
          </Button>
        </>
      }
    >
      <form id={formId} className="space-y-4" onSubmit={submit}>
        <Input
          autoFocus
          label="Channel name"
          value={name}
          disabled={save.isPending}
          onChange={(event) => setName(event.target.value)}
        />
        <AccessPicker
          serverId={serverId}
          roles={roles.data ?? []}
          access={access}
          onChange={(next) => {
            setAccess(next);
            save.reset();
          }}
        />
        <ErrorText error={roles.error ?? save.error} />
      </form>
    </Modal>
  );
}

function AccessPicker({
  serverId,
  roles,
  access,
  onChange,
}: {
  serverId: string;
  roles: ServerRole[];
  access: ChannelAccess;
  onChange: (access: ChannelAccess) => void;
}) {
  const canPost = (roleId: string) => access.post_role_ids.includes(roleId);
  const canSee = (roleId: string) => access.view_role_ids.includes(roleId) || canPost(roleId);
  const rows = roles.filter((role) => role.kind !== "admin");
  rows.sort((a, b) => Number(b.kind === "everyone") - Number(a.kind === "everyone"));

  const setSee = (roleId: string, on: boolean) =>
    onChange({
      view_role_ids: withRole(access.view_role_ids, roleId, on),
      post_role_ids: on ? access.post_role_ids : withRole(access.post_role_ids, roleId, false),
    });
  const setPost = (roleId: string, on: boolean) =>
    onChange({
      view_role_ids: access.view_role_ids,
      post_role_ids: withRole(access.post_role_ids, roleId, on),
    });

  return (
    <div className="space-y-2">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-xs text-muted-foreground">
            <th className="pb-1 text-left font-medium">Who can use it</th>
            <th className="w-16 pb-1 font-medium">See</th>
            <th className="w-16 pb-1 font-medium">Post</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((role) => {
            const everyone = role.kind === "everyone";
            const sees = !everyone && canSee(serverId);
            const posts = !everyone && canPost(serverId);
            return (
              <tr key={role.id} className="border-t border-border">
                <th scope="row" className="max-w-0 py-2 pr-2 text-left font-normal">
                  <span className="flex items-center gap-2">
                    <RoleDot role={role} />
                    <span className="truncate">{role.name}</span>
                  </span>
                </th>
                <td className="text-center">
                  <Checkbox
                    aria-label={`${role.name} can see`}
                    checked={sees || canSee(role.id)}
                    disabled={sees}
                    onCheckedChange={(on) => setSee(role.id, on === true)}
                  />
                </td>
                <td className="text-center">
                  <Checkbox
                    aria-label={`${role.name} can post`}
                    checked={posts || canPost(role.id)}
                    disabled={posts}
                    onCheckedChange={(on) => setPost(role.id, on === true)}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="text-xs text-muted-foreground">
        The owner and admins can always see and post in every channel.
      </p>
    </div>
  );
}
