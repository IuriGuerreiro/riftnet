import { Bot as BotIcon, Check, ChevronRight, Copy, KeyRound, Plus } from "lucide-react";
import { useState } from "react";

import {
  type Bot,
  type BotKey,
  type IssuedBotKey,
  useBotKeys,
  useBots,
  useBotServers,
  useCreateBot,
  useIssueBotKey,
  useRevokeBotKey,
  useSetBotServer,
} from "@/api/bots";
import { Button, ConfirmDialog, ErrorText, fieldClass, Input, Modal } from "@/components/form";
import { useMyServers } from "@/features/servers/useMyServers";
import { cn } from "@/lib/utils";

const MAX_BOT_NAME = 32;
const MAX_KEY_NAME = 100;

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" });
}

function NameDialog({
  title,
  label,
  maxLength,
  submitLabel,
  pending,
  error,
  onSubmit,
  onClose,
}: {
  title: string;
  label: string;
  maxLength: number;
  submitLabel: string;
  pending: boolean;
  error: unknown;
  onSubmit: (name: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const trimmed = name.trim();
  const close = () => {
    if (!pending) onClose();
  };
  return (
    <Modal open title={title} onClose={close}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (trimmed && !pending) onSubmit(trimmed);
        }}
      >
        <Input
          label={label}
          value={name}
          maxLength={maxLength}
          autoFocus
          onChange={(e) => setName(e.target.value)}
        />
        <ErrorText error={error} />
        <div className="flex justify-end gap-2">
          <Button variant="ghost" disabled={pending} onClick={close}>
            Cancel
          </Button>
          <Button type="submit" disabled={!trimmed || pending}>
            {submitLabel}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function NewKeyDialog({ issued, onClose }: { issued: IssuedBotKey; onClose: () => void }) {
  const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");
  return (
    <Modal open title="Copy your key" onClose={onClose}>
      <p className="text-sm text-muted-foreground">
        This is the only time you'll see this key. Store it somewhere safe. Anyone with it can act
        as your bot.
      </p>
      <div className="flex gap-2">
        <Input
          aria-label={`Key ${issued.key.name}`}
          value={issued.token}
          readOnly
          className="font-mono text-xs"
          onFocus={(e) => e.currentTarget.select()}
        />
        <Button
          onClick={() => {
            if (!globalThis.isSecureContext || !(navigator as Partial<Navigator>).clipboard) {
              setCopy("failed");
              return;
            }
            void navigator.clipboard.writeText(issued.token).then(
              () => setCopy("copied"),
              () => setCopy("failed"),
            );
          }}
        >
          {copy === "copied" ? <Check size={16} /> : <Copy size={16} />}
          {copy === "copied" ? "Copied" : "Copy"}
        </Button>
      </div>
      {copy === "failed" && (
        <p role="status" className="text-xs text-muted-foreground">
          Couldn't copy. Select the key and copy it yourself.
        </p>
      )}
      <div className="flex justify-end">
        <Button onClick={onClose}>Done</Button>
      </div>
    </Modal>
  );
}

function KeyRow({ k, onRevoke }: { k: BotKey; onRevoke: () => void }) {
  const revokedAt = k.revoked_at;
  const revoked = revokedAt !== null;
  return (
    <li className="flex items-center gap-3 px-3 py-2.5 text-sm">
      <KeyRound className="size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1">
        <span className={cn("block truncate font-medium", revoked && "text-muted-foreground")}>
          {k.name}
        </span>
        <span className="block text-xs text-muted-foreground">
          {revokedAt === null
            ? `Created ${formatDate(k.created_at)}`
            : `Revoked ${formatDate(revokedAt)}`}
        </span>
      </span>
      {!revoked && (
        <Button variant="ghost" size="sm" className="text-destructive" onClick={onRevoke}>
          Revoke
        </Button>
      )}
    </li>
  );
}

function BotKeys({ bot }: { bot: Bot }) {
  const keys = useBotKeys(bot.id);
  const issue = useIssueBotKey(bot.id);
  const revoke = useRevokeBotKey(bot.id);
  const [naming, setNaming] = useState(false);
  const [issued, setIssued] = useState<IssuedBotKey | null>(null);
  const [revoking, setRevoking] = useState<BotKey | null>(null);

  return (
    <div className="space-y-3 border-t border-white/[0.04] px-3 pt-3 pb-4">
      <div className="flex items-center gap-2">
        <h4 className="flex-1 text-[13px] font-medium text-muted-foreground">API keys</h4>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            issue.reset();
            setNaming(true);
          }}
        >
          <Plus size={14} />
          New key
        </Button>
      </div>
      {keys.data?.length === 0 && (
        <p className="text-sm text-muted-foreground">No keys yet. Make one to connect your bot.</p>
      )}
      {keys.data && keys.data.length > 0 && (
        <ul className="divide-y divide-white/[0.04] rounded-lg bg-white/[0.02]">
          {[...keys.data].reverse().map((k) => (
            <KeyRow
              key={k.id}
              k={k}
              onRevoke={() => {
                revoke.reset();
                setRevoking(k);
              }}
            />
          ))}
        </ul>
      )}
      <ErrorText error={keys.error} />

      {naming && (
        <NameDialog
          title="New API key"
          label="Key name"
          maxLength={MAX_KEY_NAME}
          submitLabel="Create key"
          pending={issue.isPending}
          error={issue.error}
          onClose={() => setNaming(false)}
          onSubmit={(name) =>
            issue.mutate(name, {
              onSuccess: (result) => {
                setNaming(false);
                setIssued(result);
              },
            })
          }
        />
      )}
      {issued && <NewKeyDialog issued={issued} onClose={() => setIssued(null)} />}
      <ConfirmDialog
        open={revoking !== null}
        title="Revoke key?"
        confirmLabel="Revoke"
        mutation={revoke}
        onClose={() => setRevoking(null)}
        onConfirm={() =>
          revoking && revoke.mutate(revoking.id, { onSuccess: () => setRevoking(null) })
        }
      >
        Anything using <strong className="text-foreground">{revoking?.name}</strong> will stop
        working right away. This can't be undone.
      </ConfirmDialog>
    </div>
  );
}

function BotServers({ bot }: { bot: Bot }) {
  const joined = useBotServers(bot.id);
  const mine = useMyServers();
  const change = useSetBotServer(bot.id);
  const joinedIds = new Set(joined.data?.map((s) => s.id));
  const available = mine.data?.filter((s) => s.is_owner && !joinedIds.has(s.id)) ?? [];

  return (
    <div className="space-y-3 border-t border-white/[0.04] px-3 pt-3 pb-4">
      <h4 className="text-[13px] font-medium text-muted-foreground">Servers</h4>
      {joined.data?.length === 0 && (
        <p className="text-sm text-muted-foreground">
          Not in any server yet. You can add it to servers you own.
        </p>
      )}
      {joined.data && joined.data.length > 0 && (
        <ul className="divide-y divide-white/[0.04] rounded-lg bg-white/[0.02]">
          {joined.data.map((server) => (
            <li key={server.id} className="flex items-center gap-3 px-3 py-2 text-sm">
              <span className="min-w-0 flex-1 truncate font-medium">{server.name}</span>
              <Button
                variant="ghost"
                size="sm"
                disabled={change.isPending}
                aria-label={`Remove from ${server.name}`}
                onClick={() => change.mutate({ serverId: server.id, member: false })}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
      {joined.data && available.length > 0 && (
        <select
          aria-label={`Add ${bot.name} to a server`}
          className={cn(fieldClass, "h-9 py-1")}
          value=""
          disabled={change.isPending}
          onChange={(e) => change.mutate({ serverId: e.currentTarget.value, member: true })}
        >
          <option value="" disabled>
            Add to a server…
          </option>
          {available.map((server) => (
            <option key={server.id} value={server.id}>
              {server.name}
            </option>
          ))}
        </select>
      )}
      <ErrorText error={joined.error ?? mine.error ?? change.error} />
    </div>
  );
}

function BotCard({ bot, open, onToggle }: { bot: Bot; open: boolean; onToggle: () => void }) {
  return (
    <li className="overflow-hidden rounded-xl bg-white/[0.03]">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex w-full items-center gap-3 px-3 py-3 text-left outline-none hover:bg-white/[0.02] focus-visible:ring-2 focus-visible:ring-brand"
      >
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-brand/15 text-brand">
          <BotIcon className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{bot.name}</span>
          <span className="block text-xs text-muted-foreground">
            Created {formatDate(bot.created_at)}
          </span>
        </span>
        <ChevronRight
          className={cn("size-4 text-muted-foreground transition-transform", open && "rotate-90")}
        />
      </button>
      {open && (
        <>
          <BotKeys bot={bot} />
          <BotServers bot={bot} />
        </>
      )}
    </li>
  );
}

export function BotSettings() {
  const bots = useBots();
  const create = useCreateBot();
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  return (
    <div className="space-y-6">
      <section className="flex items-start gap-4">
        <div className="flex-1">
          <h3 className="text-[15px] font-semibold">Your bots</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Make a bot and give it an API key. Your code uses the key to sign in as the bot.
          </p>
        </div>
        <Button
          onClick={() => {
            create.reset();
            setCreating(true);
          }}
        >
          <Plus size={16} />
          New bot
        </Button>
      </section>

      {bots.isPending && <p className="text-sm text-muted-foreground">Loading bots…</p>}
      {bots.data?.length === 0 && (
        <div className="rounded-xl border border-dashed border-white/[0.08] p-8 text-center">
          <BotIcon className="mx-auto size-6 text-muted-foreground" />
          <p className="mt-2 text-sm text-muted-foreground">You don't have any bots yet.</p>
        </div>
      )}
      {bots.data && bots.data.length > 0 && (
        <ul className="space-y-2">
          {bots.data.map((b) => (
            <BotCard
              key={b.id}
              bot={b}
              open={openId === b.id}
              onToggle={() => setOpenId(openId === b.id ? null : b.id)}
            />
          ))}
        </ul>
      )}
      <ErrorText error={bots.error} />

      {creating && (
        <NameDialog
          title="New bot"
          label="Bot name"
          maxLength={MAX_BOT_NAME}
          submitLabel="Create bot"
          pending={create.isPending}
          error={create.error}
          onClose={() => setCreating(false)}
          onSubmit={(name) =>
            create.mutate(name, {
              onSuccess: (created) => {
                setCreating(false);
                setOpenId(created.id);
              },
            })
          }
        />
      )}
    </div>
  );
}
