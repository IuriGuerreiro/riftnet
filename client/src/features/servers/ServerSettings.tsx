import { type SubmitEvent, useEffect, useState } from "react";

import { Button, ErrorText, Input } from "@/components/form";
import { SettingsFrame } from "@/features/settings/SettingsFrame";

import { useServerMutation } from "../../api/server-roles";
import {
  renameServer,
  type ServerSummary,
  unbanServerMember,
  useServerMembers,
} from "../../api/servers";
import { Avatar } from "../../components/Avatar";
import { MemberSettings } from "./MemberSettings";
import { RoleSettings } from "./RoleSettings";
import { ServerImages } from "./ServerImages";
import { type SettingsTab, settingsTabs } from "./settingsTabs";

export function ServerSettings({
  server,
  onClose,
}: {
  server: ServerSummary;
  onClose: () => void;
}) {
  const tabs = settingsTabs(server);
  const [picked, setPicked] = useState<SettingsTab>();
  const tab = tabs.find(([name]) => name === picked)?.[0] ?? tabs[0]?.[0];
  useEffect(() => {
    if (!tab) onClose();
  }, [tab, onClose]);
  if (!tab) return null;
  return (
    <SettingsFrame
      title="Server settings"
      fill={tab === "Appearance"}
      nav={[[server.name, tabs]]}
      tab={tab}
      onTab={setPicked}
      onClose={onClose}
    >
      {tab === "Overview" && <Overview server={server} />}
      {tab === "Appearance" && <ServerImages key={server.id} server={server} />}
      {tab === "Roles" && <RoleSettings server={server} />}
      {tab === "Members" && <MemberSettings server={server} />}
      {tab === "Bans" && <Bans serverId={server.id} />}
    </SettingsFrame>
  );
}

function Overview({ server }: { server: ServerSummary }) {
  const [edited, setEdited] = useState<string>();
  const name = edited ?? server.name;
  const rename = useServerMutation(server.id, (next: string) => renameServer(server.id, next));
  const next = name.trim();
  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    if (next && next !== server.name)
      rename.mutate(next, { onSuccess: () => setEdited(undefined) });
  };
  return (
    <div className="max-w-md">
      <form onSubmit={submit} className="space-y-4">
        <Input
          label="Server name"
          value={name}
          maxLength={100}
          disabled={rename.isPending}
          onChange={(event) => setEdited(event.target.value)}
        />
        <ErrorText error={rename.error} />
        <Button type="submit" disabled={rename.isPending || !next || next === server.name}>
          {rename.isPending ? "Saving…" : "Save"}
        </Button>
      </form>
    </div>
  );
}

function Bans({ serverId }: { serverId: string }) {
  const bans = useServerMembers(serverId, "bans");
  const unban = useServerMutation(serverId, (memberId: string) =>
    unbanServerMember(serverId, memberId),
  );
  return (
    <div className="space-y-3">
      {bans.isPending && <p className="text-sm text-muted-foreground">Loading…</p>}
      <ErrorText error={bans.error ?? unban.error} />
      {bans.isError && (
        <Button variant="ghost" onClick={() => void bans.refetch()}>
          Retry
        </Button>
      )}
      {bans.data?.length === 0 && (
        <p className="text-sm text-muted-foreground">Nobody is banned.</p>
      )}
      <ul className="space-y-1">
        {bans.data?.map((member) => (
          <li key={member.id} className="flex items-center gap-3 rounded-lg px-2 py-1.5">
            <Avatar userId={member.id} />
            <span className="min-w-0 flex-1 truncate text-sm">{member.name}</span>
            <Button
              size="sm"
              variant="secondary"
              aria-label={`Unban ${member.name}`}
              disabled={unban.isPending}
              onClick={() => unban.mutate(member.id)}
            >
              Unban
            </Button>
          </li>
        ))}
      </ul>
      {bans.hasNextPage && (
        <Button
          variant="ghost"
          disabled={bans.isFetching}
          onClick={() => void bans.fetchNextPage()}
        >
          Load more
        </Button>
      )}
    </div>
  );
}
