import { useNavigate } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowUp,
  ChevronRight,
  Copy,
  FolderInput,
  Hash,
  Lock,
  Pencil,
  Plus,
  Settings,
  Trash2,
} from "lucide-react";
import { type DragEvent, useState } from "react";

import {
  type Category,
  type LayoutChange,
  useCategories,
  useLayoutChange,
} from "@/api/server-layout";
import { useUnreadChannels } from "@/api/server-unread";
import { channelIsPrivate, type ServerChannel } from "@/api/servers";
import { ConfirmDialog, ErrorText, PromptDialog } from "@/components/form";
import { IconButton } from "@/components/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { cn } from "@/lib/utils";
import { platform } from "@/platform";
import { useAuth } from "@/stores/auth";
import { useUi } from "@/stores/ui";

import { CountPill } from "../shell/parts";
import { sidebarPrefs } from "./sidebarPrefs";

interface Drag {
  kind: "category" | "channel";
  id: string;
}
type Group = Category & { channels: ServerChannel[] };
type CategoryAction = { kind: "create" } | { kind: "rename" | "delete"; category: Category };

export function CategoryDialog({
  serverId,
  action,
  close,
}: {
  serverId: string;
  action: CategoryAction;
  close: () => void;
}) {
  const save = useLayoutChange(serverId);
  if (action.kind === "delete")
    return (
      <ConfirmDialog
        title={`Delete ${action.category.name}?`}
        confirmLabel="Delete category"
        mutation={save}
        onClose={close}
        onConfirm={() =>
          save.mutate({ action: "delete", id: action.category.id }, { onSuccess: close })
        }
      >
        Channels move to Text channels. Their messages and permissions stay the same.
      </ConfirmDialog>
    );
  const creating = action.kind === "create";
  return (
    <PromptDialog
      title={creating ? "Create category" : "Rename category"}
      label="Category name"
      maxLength={50}
      initial={creating ? "" : action.category.name}
      submitLabel={creating ? "Create" : "Save"}
      mutation={save}
      onClose={close}
      onSubmit={(name) =>
        save.mutate(
          creating
            ? { action: "create", name }
            : { action: "rename", id: action.category.id, name },
          { onSuccess: close },
        )
      }
    />
  );
}

export function ChannelList({
  serverId,
  channels,
  selected,
  manage,
  onEdit,
  onCreate,
}: {
  serverId: string;
  channels: ServerChannel[];
  selected?: string;
  manage: boolean;
  onEdit: (channel: ServerChannel) => void;
  onCreate: (category?: string) => void;
}) {
  const user = useAuth((s) => s.user?.id);
  const unread = new Map(
    useUnreadChannels()
      .filter((a) => a.server_id === serverId)
      .map((a) => [a.channel_id, a]),
  );
  const prefs = sidebarPrefs(user, serverId);
  const [collapsed, setCollapsed] = useState(prefs.collapsed);
  const [drag, setDrag] = useState<Drag>();
  const [target, setTarget] = useState<string>();
  const [dialog, setDialog] = useState<CategoryAction>();
  const [copyError, setCopyError] = useState(false);
  const categories = useCategories(serverId);
  const move = useLayoutChange(serverId);
  const navigate = useNavigate({ from: "/" });
  const closeNav = useUi((s) => s.setNavOpen);
  const uncategorized: Group = { id: "", name: "Text channels", channels: [] };
  const groups: Group[] = [
    uncategorized,
    ...(categories.data ?? []).map((g) => ({ ...g, channels: [] })),
  ];
  for (const c of channels)
    (groups.find((g) => g.id === c.category_id) ?? uncategorized).channels.push(c);
  function collapse(id: string, hide: boolean) {
    const next = new Set(collapsed);
    if (hide) next.add(id || "default");
    else next.delete(id || "default");
    prefs.saveCollapsed(next);
    setCollapsed(next);
  }
  function apply(change: LayoutChange) {
    if (move.isPending) return;
    move.mutate(change, {
      onSuccess: () => {
        if (change.action === "move_channel") collapse(change.category ?? "", false);
      },
    });
  }
  function end() {
    setTarget(undefined);
    setDrag(undefined);
  }
  function draggable(item: Drag) {
    return {
      draggable: manage && !move.isPending,
      onDragStart: (e: DragEvent) => {
        e.stopPropagation();
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", item.id);
        setDrag(item);
      },
      onDragEnd: end,
    };
  }
  function drop(group: Group, channel?: ServerChannel) {
    function destination(e: DragEvent) {
      if (!drag || !manage) return;
      const box = e.currentTarget.getBoundingClientRect();
      const after = e.clientY > box.top + box.height / 2;
      if (drag.kind === "category") {
        if (!group.id || drag.id === group.id) return;
        const before = after ? groups[groups.indexOf(group) + 1]?.id : group.id;
        if (before === drag.id) return;
        return {
          key: group.id + (after ? "-end" : "-start"),
          change: { action: "move_category", id: drag.id, before } as const,
        };
      }
      if (drag.id === channel?.id) return;
      const before =
        channel && after ? group.channels[group.channels.indexOf(channel) + 1]?.id : channel?.id;
      if (before === drag.id) return;
      return {
        key: channel ? channel.id + (after ? "-end" : "-start") : group.id + "-inside",
        change: {
          action: "move_channel",
          id: drag.id,
          category: group.id || undefined,
          before,
        } as const,
      };
    }
    return {
      onDragOver: (e: DragEvent) => {
        const dest = destination(e);
        if (!dest) return;
        e.preventDefault();
        e.stopPropagation();
        setTarget(dest.key);
      },
      onDrop: (e: DragEvent) => {
        const dest = destination(e);
        if (!dest) return;
        e.preventDefault();
        e.stopPropagation();
        end();
        apply(dest.change);
      },
    };
  }
  function marker(id: string) {
    return cn(
      target === id + "-start" && "shadow-[0_-2px_var(--brand-text)]",
      target === id + "-end" && "shadow-[0_2px_var(--brand-text)]",
      target === id + "-inside" && "bg-brand/15",
    );
  }
  function arrows(
    items: Category[],
    index: number,
    action: "move_channel" | "move_category",
    category?: string,
  ) {
    const id = items[index]?.id;
    if (!id) return null;
    return (
      <>
        {index > 0 && (
          <ContextMenuItem
            onSelect={() => apply({ action, id, category, before: items[index - 1]?.id })}
          >
            <ArrowUp />
            Move up
          </ContextMenuItem>
        )}
        {index < items.length - 1 && (
          <ContextMenuItem
            onSelect={() => apply({ action, id, category, before: items[index + 2]?.id })}
          >
            <ArrowDown />
            Move down
          </ContextMenuItem>
        )}
      </>
    );
  }
  function row(c: ServerChannel, group: Group, index: number) {
    const activity = unread.get(c.id);
    const active = c.id === selected;
    const Icon = channelIsPrivate(c, serverId) ? Lock : Hash;
    const edit = () => onEdit(c);
    const open = () => {
      closeNav(false);
      void navigate({ search: { server: serverId, channel: c.id } });
    };
    return (
      <li
        key={c.id}
        {...drop(group, c)}
        className={cn("group/ch relative rounded-lg", marker(c.id))}
      >
        <ContextMenu>
          <ContextMenuTrigger asChild>
            <button
              type="button"
              {...draggable({ kind: "channel", id: c.id })}
              aria-current={active ? "page" : undefined}
              onClick={open}
              className={cn(
                "flex h-9 w-full items-center gap-2 rounded-lg px-2.5 text-left text-sm transition-colors",
                active
                  ? "bg-brand/20 font-semibold text-foreground ring-1 ring-brand/20 ring-inset"
                  : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                activity && "font-semibold text-foreground",
                manage && "group-hover/ch:pr-8",
              )}
            >
              <Icon
                aria-label={Icon === Lock ? "Private channel" : undefined}
                className={cn("size-4 shrink-0", active ? "text-brand-text" : "opacity-75")}
              />
              <span className="min-w-0 flex-1 truncate">{c.name}</span>
              {activity && (
                <span aria-label={activity.mentions ? `${activity.mentions} mentions` : "Unread"}>
                  {activity.mentions ? (
                    <CountPill count={activity.mentions} />
                  ) : (
                    <span className="block size-2 rounded-full bg-brand-text" />
                  )}
                </span>
              )}
            </button>
          </ContextMenuTrigger>
          <ContextMenuContent>
            <ContextMenuItem onSelect={open}>
              <Hash />
              Open channel
            </ContextMenuItem>
            <ContextMenuItem
              onSelect={() => {
                const url = new URL("/", platform.webUrl);
                url.searchParams.set("server", serverId);
                url.searchParams.set("channel", c.id);
                setCopyError(false);
                void navigator.clipboard.writeText(url.href).catch(() => setCopyError(true));
              }}
            >
              <Copy />
              Copy channel link
            </ContextMenuItem>
            {manage && (
              <>
                <ContextMenuItem onSelect={edit}>
                  <Settings />
                  Edit channel
                </ContextMenuItem>
                {arrows(group.channels, index, "move_channel", group.id || undefined)}
                {groups.length > 1 && (
                  <ContextMenuSub>
                    <ContextMenuSubTrigger>
                      <FolderInput />
                      Move to
                    </ContextMenuSubTrigger>
                    <ContextMenuSubContent>
                      {groups
                        .filter((g) => g.id !== group.id)
                        .map((g) => (
                          <ContextMenuItem
                            key={g.id}
                            onSelect={() =>
                              apply({
                                action: "move_channel",
                                id: c.id,
                                category: g.id || undefined,
                              })
                            }
                          >
                            {g.name}
                          </ContextMenuItem>
                        ))}
                    </ContextMenuSubContent>
                  </ContextMenuSub>
                )}
              </>
            )}
          </ContextMenuContent>
        </ContextMenu>
        {manage && (
          <IconButton
            label={`Edit #${c.name}`}
            title="Edit channel"
            onClick={edit}
            className="absolute top-1.5 right-1.5 grid size-6 place-items-center rounded-md text-muted-foreground opacity-0 group-hover/ch:opacity-100 hover:text-foreground focus-visible:opacity-100"
          >
            <Settings className="size-3.5" />
          </IconButton>
        )}
      </li>
    );
  }
  return (
    <>
      {categories.isError && (
        <button
          type="button"
          onClick={() => void categories.refetch()}
          className="px-2 text-xs text-destructive"
        >
          Couldn't load categories. Retry
        </button>
      )}
      <ErrorText error={move.error ?? (copyError ? "Could not copy the channel link." : null)} />
      {groups.map((group, i) => {
        const hide = collapsed.has(group.id || "default");
        if (!manage && !group.channels.length) return null;
        const toggle = () => collapse(group.id, !hide);
        const create = () => {
          collapse(group.id, false);
          onCreate(group.id || undefined);
        };
        return (
          <section
            key={group.id}
            className={cn("mt-3 rounded-lg", drag?.kind === "category" && marker(group.id))}
            {...(drag?.kind === "category" ? drop(group) : {})}
          >
            <div
              {...(drag?.kind === "channel" ? drop(group) : {})}
              className={cn(
                "flex h-7 items-center rounded-md pr-1 text-muted-foreground",
                target === group.id + "-inside" && "bg-brand/20",
              )}
            >
              <ContextMenu>
                <ContextMenuTrigger asChild>
                  <button
                    type="button"
                    {...(group.id ? draggable({ kind: "category", id: group.id }) : {})}
                    onClick={toggle}
                    aria-expanded={!hide}
                    className="flex h-full min-w-0 flex-1 items-center gap-1 pl-1 text-[11px] font-semibold tracking-wider uppercase hover:text-foreground"
                  >
                    <ChevronRight
                      className={cn("size-3 shrink-0 transition-transform", !hide && "rotate-90")}
                    />
                    <span className="truncate">{group.name}</span>
                  </button>
                </ContextMenuTrigger>
                <ContextMenuContent>
                  <ContextMenuItem onSelect={toggle}>
                    {hide ? "Expand" : "Collapse"}
                  </ContextMenuItem>
                  {manage && (
                    <ContextMenuItem onSelect={create}>
                      <Plus />
                      Create channel
                    </ContextMenuItem>
                  )}
                  {manage && group.id && (
                    <>
                      <ContextMenuItem
                        onSelect={() => setDialog({ kind: "rename", category: group })}
                      >
                        <Pencil />
                        Rename category
                      </ContextMenuItem>
                      {arrows(groups.slice(1), i - 1, "move_category")}
                      <ContextMenuItem
                        variant="destructive"
                        onSelect={() => setDialog({ kind: "delete", category: group })}
                      >
                        <Trash2 />
                        Delete category
                      </ContextMenuItem>
                    </>
                  )}
                </ContextMenuContent>
              </ContextMenu>
              {manage && (
                <IconButton
                  label={group.id ? `Create channel in ${group.name}` : "Create channel"}
                  onClick={create}
                  className="rounded p-1 hover:text-foreground"
                >
                  <Plus className="size-3.5" />
                </IconButton>
              )}
            </div>
            <ul className="space-y-0.5">
              {group.channels.map((c, index) =>
                !hide || unread.has(c.id) || c.id === selected ? row(c, group, index) : null,
              )}
            </ul>
            {!hide && !group.channels.length && manage && (
              <button
                type="button"
                onClick={create}
                className="w-full rounded-md border border-dashed border-border py-2 text-xs text-muted-foreground hover:text-foreground"
              >
                Add a channel
              </button>
            )}
          </section>
        );
      })}
      {dialog && (
        <CategoryDialog serverId={serverId} action={dialog} close={() => setDialog(undefined)} />
      )}
    </>
  );
}
