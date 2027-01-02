import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";

import {
  Button,
  ConfirmDialog,
  CopyField,
  ErrorText,
  Modal,
  PromptDialog,
} from "@/components/form";

import { forgetServer, isServerUnavailable } from "../../api/server-access";
import { useServerMutation } from "../../api/server-roles";
import {
  banServerMember,
  createServer,
  createServerInvite,
  kickServerMember,
  leaveServer,
  revokeServerInvite,
  type ServerSummary,
  setServerNickname,
} from "../../api/servers";
import { platform } from "../../platform";
import { MAX_DISPLAY_NAME } from "../../schemas/profile";
import { useAuth } from "../../stores/auth";
import { can, PERMISSIONS } from "./permissions";

export function CreateServerDialog({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate({ from: "/" });
  const queryClient = useQueryClient();
  const userId = useAuth((state) => state.user?.id);
  const create = useMutation({
    mutationFn: createServer,
    onSuccess: ({ server, default_channel }) => {
      queryClient.setQueryData<ServerSummary[]>(["servers", userId], (current) => [
        ...(current ?? []),
        {
          ...server,
          is_owner: true,
          permissions: PERMISSIONS.map((permission) => permission.key),
          rank: Number.MAX_SAFE_INTEGER,
        },
      ]);
      queryClient.setQueryData(["server-channels", userId, server.id], [default_channel]);
      void queryClient.invalidateQueries({ queryKey: ["servers", userId] });
      queryClient.setQueryData(["server-access", userId, server.id], true);
      void navigate({ search: { server: server.id, channel: default_channel.id } });
      onClose();
    },
  });
  return (
    <PromptDialog
      title="Create a server"
      label="Server name"
      submitLabel="Create"
      mutation={create}
      onSubmit={(name) => create.mutate(name)}
      onClose={onClose}
    />
  );
}

export function NicknameDialog({
  server,
  onClose,
}: {
  server: ServerSummary;
  onClose: () => void;
}) {
  const save = useServerMutation(server.id, (nickname: string) =>
    setServerNickname(server.id, nickname),
  );
  return (
    <PromptDialog
      title="Change nickname"
      label="Nickname"
      hint={`Only shown in ${server.name}. Leave it empty to use your display name.`}
      initial={server.nickname ?? ""}
      maxLength={MAX_DISPLAY_NAME}
      allowEmpty
      submitLabel="Save"
      mutation={save}
      onSubmit={(nickname) => save.mutate(nickname, { onSuccess: onClose })}
      onClose={onClose}
    />
  );
}

export function InviteDialog({ server, onClose }: { server: ServerSummary; onClose: () => void }) {
  const serverId = server.id;
  const invite = useMutation({ mutationFn: () => createServerInvite(serverId) });
  const revoke = useMutation({
    mutationFn: () => revokeServerInvite(serverId),
    onSuccess: () => invite.reset(),
  });
  const token = invite.data?.token;
  const url = token ? new URL("/", platform.webUrl) : undefined;
  if (token && url) url.searchParams.set("invite", token);

  return (
    <Modal open title="Invite people" onClose={onClose}>
      {url ? (
        <>
          <CopyField label="Invite link" value={url.href} noun="link" />
          {can(server, "manage_server") && (
            <button
              type="button"
              className="text-xs text-danger hover:underline"
              disabled={revoke.isPending}
              onClick={() => revoke.mutate()}
            >
              Revoke this link
            </button>
          )}
        </>
      ) : (
        <>
          <p className="text-sm text-fg-muted">Make a link that lets friends join this server.</p>
          <Button
            disabled={invite.isPending}
            onClick={() => {
              revoke.reset();
              invite.mutate();
            }}
          >
            {invite.isPending ? "Creating…" : "Create invite link"}
          </Button>
        </>
      )}
      <ErrorText error={invite.error ?? revoke.error} />
    </Modal>
  );
}

export function LeaveServerDialog({
  server,
  onUnavailable,
  onClose,
}: {
  server: ServerSummary;
  onUnavailable: () => void;
  onClose: () => void;
}) {
  const userId = useAuth((state) => state.user?.id);
  const queryClient = useQueryClient();
  const navigate = useNavigate({ from: "/" });
  const leave = useMutation({
    mutationFn: () => leaveServer(server.id),
    onSuccess: () => {
      forgetServer(queryClient, userId, server.id);
      void navigate({ search: {}, replace: true });
    },
    onError: (error) => {
      if (isServerUnavailable(error)) onUnavailable();
    },
  });
  return (
    <ConfirmDialog
      title={`Leave ${server.name}`}
      confirmLabel="Leave server"
      mutation={leave}
      onConfirm={() => leave.mutate()}
      onClose={onClose}
    >
      You won't be able to rejoin unless someone invites you again.
    </ConfirmDialog>
  );
}

export function RemoveMemberDialog({
  serverId,
  member,
  action,
  onClose,
}: {
  serverId: string;
  member: { id: string; name: string };
  action: "kick" | "ban";
  onClose: () => void;
}) {
  const remove = useServerMutation(serverId, () =>
    action === "ban" ? banServerMember(serverId, member.id) : kickServerMember(serverId, member.id),
  );
  const verb = action === "ban" ? "Ban" : "Kick";
  return (
    <ConfirmDialog
      title={`${verb} ${member.name}`}
      confirmLabel={verb}
      mutation={remove}
      onConfirm={() => remove.mutate(undefined, { onSuccess: onClose })}
      onClose={onClose}
    >
      {action === "ban"
        ? "They'll be removed and can't rejoin until you unban them."
        : "They'll be removed and lose their roles. They can rejoin with an invite link."}
    </ConfirmDialog>
  );
}
