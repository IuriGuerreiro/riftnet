import {
  CircleAlert,
  Copy,
  CornerUpLeft,
  Flag,
  MoreHorizontal,
  Pencil,
  SmilePlus,
  Trash2,
} from "lucide-react";
import { Fragment, type ReactNode, useState } from "react";

import { Markdown } from "@/components/Markdown";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { isOnlyEmoji } from "@/features/emoji/data";
import { Emoji } from "@/features/emoji/Emoji";
import { EmojiText } from "@/features/emoji/EmojiText";
import { Attachments } from "@/features/media/Attachments";
import { YouTubeEmbeds } from "@/features/media/YouTubeEmbeds";
import { ReactionChipButton } from "@/features/reactions/ReactionChipButton";
import { ReactionPicker } from "@/features/reactions/ReactionPicker";
import { useNameFor } from "@/features/session/useRealtime";
import { formatStamp } from "@/lib/time";
import { cn } from "@/lib/utils";
import { type ChatMessage, useChat } from "@/stores/chat";
import { useConnection } from "@/stores/connection";
import { useSafety } from "@/stores/safety";

import { messageDomId } from "./jumpTo";
import { MessageEditor } from "./MessageEditor";
import { MessageFrame, MessageText } from "./MessageFrame";
import { ReplyQuote } from "./ReplyQuote";

const QUICK = ["👍", "😂", "🔥"];

interface MenuItem {
  label: string;
  icon: ReactNode;
  onSelect: () => void;
  danger?: boolean;
  separatorBefore?: boolean;
}

function MenuRows({ items, kind }: { items: MenuItem[]; kind: "context" | "dropdown" }) {
  const Item = kind === "context" ? ContextMenuItem : DropdownMenuItem;
  const Separator = kind === "context" ? ContextMenuSeparator : DropdownMenuSeparator;
  return items.map((item) => (
    <Fragment key={item.label}>
      {item.separatorBefore && <Separator />}
      <Item
        variant={item.danger ? "destructive" : "default"}
        onSelect={item.onSelect}
        className="justify-between"
      >
        {item.label}
        <span className="[&_svg]:size-4">{item.icon}</span>
      </Item>
    </Fragment>
  ));
}

function ToolButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick?: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:bg-accent"
    >
      {children}
    </button>
  );
}

export function MessageRow({
  m,
  mine,
  header,
  time,
  conversationId,
  onDelete,
}: {
  m: ChatMessage;
  mine: boolean;
  header: boolean;
  time: Date;
  conversationId: bigint;
  onDelete: (m: ChatMessage) => void;
}) {
  const ws = useConnection((s) => s.ws);
  const { edit, setReplyingTo, toggleReaction, retry, dismiss } = useChat();
  const nameFor = useNameFor();
  const [editing, setEditing] = useState(false);
  const [picker, setPicker] = useState<"toolbar" | "row" | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const openReport = useSafety((s) => s.openReport);
  const live = !m.pending && m.id !== 0n && !!ws;
  const canChange = mine && live;
  const reactions = m.reactions ?? [];
  const edited = m.editedAt ? (
    <span
      className="ml-1 text-[11px] text-muted-foreground"
      title={new Date(Number(m.editedAt)).toLocaleString()}
    >
      (edited)
    </span>
  ) : null;

  async function save(draft: string) {
    if (!ws) return;
    const text = draft.trim();
    if (!text || text === m.text) {
      setEditing(false);
      return;
    }
    if (await edit(ws, m.id, text)) setEditing(false);
  }
  const react = (emoji: string) => ws && void toggleReaction(ws, m.id, emoji);
  const add = (emoji: string) => {
    if (!reactions.some((r) => r.emoji === emoji && r.me)) react(emoji);
  };

  const menu: MenuItem[] = [
    {
      label: "Add reaction",
      icon: <SmilePlus />,
      onSelect: () => requestAnimationFrame(() => setPicker("toolbar")),
    },
    { label: "Reply", icon: <CornerUpLeft />, onSelect: () => setReplyingTo(m.id) },
    ...(canChange && m.text
      ? [{ label: "Edit message", icon: <Pencil />, onSelect: () => setEditing(true) }]
      : []),
    ...(m.text
      ? [
          {
            label: "Copy text",
            icon: <Copy />,
            onSelect: () => void navigator.clipboard.writeText(m.text),
            separatorBefore: true,
          },
        ]
      : []),
    ...(canChange
      ? [
          {
            label: "Delete message",
            icon: <Trash2 />,
            onSelect: () => onDelete(m),
            danger: true,
            separatorBefore: true,
          },
        ]
      : []),
    ...(!mine && live
      ? [
          {
            label: "Report message",
            icon: <Flag />,
            onSelect: () =>
              openReport({ userId: m.authorId.toString(), conversationId, messageId: m.id }),
            danger: true,
            separatorBefore: true,
          },
        ]
      : []),
  ];

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild disabled={editing || !live}>
        <MessageFrame
          id={m.id !== 0n ? messageDomId(m.id) : undefined}
          head={header}
          authorId={m.authorId}
          authorName={nameFor(m.authorId)}
          time={time}
          active={picker !== null || editing || menuOpen}
          quote={
            m.replyTo !== undefined && (
              <ReplyQuote conversationId={conversationId} replyTo={m.replyTo} />
            )
          }
        >
          {editing ? (
            <MessageEditor
              initial={m.text}
              onSave={(t) => void save(t)}
              onCancel={() => setEditing(false)}
            />
          ) : (
            m.text && (
              <MessageText
                className={cn(m.pending && "opacity-55", m.failed && "text-destructive/90")}
              >
                {isOnlyEmoji(m.text) ? (
                  <>
                    <EmojiText text={m.text} size={44} />
                    {edited}
                  </>
                ) : (
                  <Markdown text={m.text} suffix={edited ?? undefined} />
                )}
              </MessageText>
            )
          )}

          {m.text && !editing && !m.pending && !m.failed && <YouTubeEmbeds text={m.text} />}

          {m.attachments?.length ? (
            <Attachments items={m.attachments} authorId={m.authorId} time={formatStamp(time)} />
          ) : null}

          {m.failed && (
            <p className="mt-0.5 flex items-center gap-1.5 text-xs text-destructive">
              <CircleAlert className="size-3.5" /> Message failed to send.
              {m.nonce && (
                <>
                  <button
                    type="button"
                    disabled={!ws}
                    onClick={() => ws && m.nonce && void retry(ws, m.nonce)}
                    className="font-medium underline-offset-2 hover:underline disabled:opacity-50"
                  >
                    Retry
                  </button>
                  <button
                    type="button"
                    onClick={() => m.nonce && dismiss(m.nonce)}
                    className="text-muted-foreground underline-offset-2 hover:underline"
                  >
                    Dismiss
                  </button>
                </>
              )}
            </p>
          )}

          {reactions.length > 0 && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1">
              {reactions.map((r) => (
                <ReactionChipButton key={r.emoji} messageId={m.id} r={r} disabled={!live} />
              ))}
              {live && (
                <ReactionPicker
                  open={picker === "row"}
                  onOpenChange={(v) => setPicker(v ? "row" : null)}
                  onPick={add}
                  align="start"
                >
                  <button
                    type="button"
                    aria-label="Add reaction"
                    className={cn(
                      "grid h-7 w-8 place-items-center rounded-lg bg-surface-2 text-muted-foreground transition-opacity hover:text-foreground focus-visible:opacity-100",
                      picker === "row" ? "opacity-100" : "opacity-0 group-hover/msg:opacity-100",
                    )}
                  >
                    <SmilePlus className="size-4" />
                  </button>
                </ReactionPicker>
              )}
            </div>
          )}

          {live && !editing && (
            <div
              className={cn(
                "absolute -top-4 right-4 z-20 items-center gap-0.5 rounded-xl border border-border bg-popover p-1 shadow-lg shadow-black/30",
                picker === "toolbar" || menuOpen
                  ? "flex"
                  : "hidden group-hover/msg:flex group-has-[:focus-visible]/msg:flex [@media(hover:none)]:flex",
              )}
            >
              {QUICK.map((e) => (
                <button
                  key={e}
                  type="button"
                  aria-label={`React ${e}`}
                  aria-pressed={reactions.some((r) => r.emoji === e && r.me)}
                  onClick={() => react(e)}
                  className="grid size-8 place-items-center rounded-lg transition-transform hover:scale-110 hover:bg-accent focus-visible:bg-accent"
                >
                  <Emoji emoji={e} size={20} />
                </button>
              ))}
              <span className="mx-0.5 h-5 w-px bg-border" />
              <ReactionPicker
                open={picker === "toolbar"}
                onOpenChange={(v) => setPicker(v ? "toolbar" : null)}
                onPick={add}
              >
                <button
                  type="button"
                  aria-label="Add reaction"
                  title="Add reaction"
                  className="grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <SmilePlus className="size-[18px]" />
                </button>
              </ReactionPicker>
              <ToolButton label="Reply" onClick={() => setReplyingTo(m.id)}>
                <CornerUpLeft className="size-[18px]" />
              </ToolButton>
              {canChange && m.text && (
                <ToolButton label="Edit" onClick={() => setEditing(true)}>
                  <Pencil className="size-[17px]" />
                </ToolButton>
              )}
              <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label="More"
                    title="More"
                    className="grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground data-[state=open]:bg-accent"
                  >
                    <MoreHorizontal className="size-[18px]" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52">
                  <MenuRows items={menu} kind="dropdown" />
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          )}
        </MessageFrame>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-52">
        <MenuRows items={menu} kind="context" />
      </ContextMenuContent>
    </ContextMenu>
  );
}
