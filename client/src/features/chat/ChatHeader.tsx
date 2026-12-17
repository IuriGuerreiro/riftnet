import { LogOut, Pencil, Phone, PhoneCall, Settings2, UserPlus, Users } from "lucide-react";
import { type ComponentProps, useEffect, useState } from "react";

import { ConfirmDialog, PromptDialog } from "@/components/form";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toneFor } from "@/lib/tone";
import { cn } from "@/lib/utils";
import { useCalls } from "@/stores/calls";
import { useProfile } from "@/stores/profiles";
import { useIsBlocked } from "@/stores/safety";

import { AvatarWithStatus } from "../../components/AvatarWithStatus";
import type { Conversation } from "../../gen/v1/conversations_pb";
import { isGroup, useChat } from "../../stores/chat";
import { useConnection } from "../../stores/connection";
import { useUi } from "../../stores/ui";
import { MuteButton } from "../notifications/MuteButton";
import { ProfileTrigger } from "../profile/ProfileTrigger";
import { useNameFor } from "../session/useRealtime";
import { otherMember } from "../sidebar/conversation";

const MAX_GROUP = 5;
const CALL_ERROR_MS = 8000;

function HeaderButton({
  label,
  active = false,
  className,
  ...props
}: { label: string; active?: boolean } & ComponentProps<"button">) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      {...props}
      className={cn(
        "grid size-8 place-items-center rounded-md transition-colors data-[state=open]:bg-accent",
        active
          ? "bg-accent text-foreground"
          : "text-muted-foreground hover:bg-accent hover:text-foreground",
        className,
      )}
    />
  );
}

export function ChatHeader({ conversation: c }: { conversation: Conversation }) {
  const { ws, user: me } = useConnection();
  const { addMember, renameGroup, leaveGroup } = useChat();
  const { membersOpen, toggleMembers, stageOpen, setStageOpen } = useUi();
  const currentCall = useCalls((s) => s.current?.conversationId);
  const startCall = useCalls((s) => s.call);
  const callError = useCalls((s) => s.error);
  useEffect(() => () => useCalls.setState({ error: null }), [c.id]);
  useEffect(() => {
    if (!callError) return;
    const timer = setTimeout(() => useCalls.setState({ error: null }), CALL_ERROR_MS);
    return () => clearTimeout(timer);
  }, [callError]);
  const inThisCall = currentCall === c.id;
  const inOtherCall = currentCall !== undefined && !inThisCall;
  const nameFor = useNameFor();
  const [dialog, setDialog] = useState<"rename" | "add" | "leave" | null>(null);
  const group = isGroup(c);
  const other = otherMember(c, me?.id);
  const otherProfile = useProfile(other?.id.toString() ?? "");
  const blocked = useIsBlocked(group ? undefined : other?.id);
  const tone = toneFor(c.id.toString());
  const close = () => setDialog(null);

  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border px-4">
      {group ? (
        <span
          className="grid size-7 shrink-0 place-items-center rounded-[30%] ring-1 ring-white/[0.09] ring-inset"
          style={{ background: tone.bg, color: tone.fg }}
        >
          <Users className="size-4" />
        </span>
      ) : (
        other && (
          <ProfileTrigger userId={other.id} label={nameFor(other.id)} className="rounded-full">
            <AvatarWithStatus userId={other.id} size="xs" ringClass="border-background" />
          </ProfileTrigger>
        )
      )}
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-[15px] leading-tight font-semibold">
          {group ? c.name : nameFor(other?.id)}
        </h1>
        <p className="truncate text-xs text-muted-foreground">
          {group
            ? `${c.members.length} of ${MAX_GROUP} members`
            : otherProfile?.username
              ? `@${otherProfile.username}`
              : "Direct message"}
        </p>
      </div>

      <div className="flex items-center gap-0.5">
        {callError && !inThisCall && (
          <span
            role="alert"
            className="mr-1 max-w-56 truncate text-xs text-destructive"
            title={callError}
          >
            Couldn't start the call: {callError}
          </span>
        )}
        {inThisCall ? (
          <HeaderButton
            label={stageOpen ? "Back to call" : "Open call"}
            onClick={() => setStageOpen(true)}
          >
            <PhoneCall className="size-[18px] text-success" />
          </HeaderButton>
        ) : blocked ? null : (
          <HeaderButton
            label={inOtherCall ? "Already in a call" : "Start voice call"}
            disabled={!ws || inOtherCall}
            onClick={() => {
              if (!ws) return;
              void startCall(ws, c.id);
              setStageOpen(true);
            }}
            className="disabled:opacity-40"
          >
            <Phone className="size-[18px]" />
          </HeaderButton>
        )}
        <MuteButton conversationId={c.id} />
        <HeaderButton
          label={
            membersOpen
              ? group
                ? "Hide members"
                : "Hide profile"
              : group
                ? "Show members"
                : "Show profile"
          }
          active={membersOpen}
          onClick={toggleMembers}
          className="max-lg:hidden"
        >
          <Users className="size-[18px]" />
        </HeaderButton>
        {group && (
          <>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <HeaderButton label="Group options">
                  <Settings2 className="size-[18px]" />
                </HeaderButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  disabled={c.members.length >= MAX_GROUP}
                  onSelect={() => setDialog("add")}
                >
                  <UserPlus /> {c.members.length >= MAX_GROUP ? "Group is full" : "Add people"}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setDialog("rename")}>
                  <Pencil /> Rename group
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={() => setDialog("leave")}>
                  <LogOut /> Leave group
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        )}
      </div>

      {dialog === "rename" && (
        <PromptDialog
          title="Rename group"
          label="Group name"
          initial={c.name}
          submitLabel="Save"
          onSubmit={(name) => {
            if (ws) void renameGroup(ws, name);
            close();
          }}
          onClose={close}
        />
      )}
      {dialog === "add" && (
        <PromptDialog
          title="Add member"
          label="Username"
          placeholder="username"
          submitLabel="Add"
          onSubmit={(username) => {
            if (ws) void addMember(ws, username);
            close();
          }}
          onClose={close}
        />
      )}
      <ConfirmDialog
        open={dialog === "leave"}
        title={`Leave ${c.name}`}
        confirmLabel="Leave group"
        onConfirm={() => {
          if (ws) void leaveGroup(ws);
          close();
        }}
        onClose={close}
      >
        You won't get messages from this group anymore unless someone adds you back.
      </ConfirmDialog>
    </header>
  );
}
