import { ArrowUp, CornerUpLeft, Plus, Smile, X } from "lucide-react";
import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";

import { Avatar } from "@/components/Avatar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { searchEmoji, useEmojiIndex } from "@/features/emoji/data";
import { Emoji } from "@/features/emoji/Emoji";
import { EmojiPicker } from "@/features/emoji/EmojiPicker";
import { cn } from "@/lib/utils";

import { getDraft, restoreDraft, saveDraft } from "./drafts";
import { StagedTray } from "./StagedTray";
import type { useAttachmentUpload } from "./useAttachmentUpload";

const MAX_LENGTH = 4000;
const PARTIAL = /(^|\s):([a-z0-9_+-]{2,})$/i;
const COMPLETE = /(?<!\S):([a-z0-9_+-]+):$/i;
const MENTION = /(^|\s)@([\w.]*)$/;

export interface Mentionable {
  id: string;
  username: string;
  name: string;
}

export interface ReplyPreview {
  name: string;
  text: string;
}

interface Suggestion {
  key: string;
  insert: string;
  label: ReactNode;
  hint?: ReactNode;
}

export function Composer({
  draftKey,
  placeholder,
  disabled = false,
  above,
  members = [],
  replyTo,
  onCancelReply,
  uploads,
  onType,
  onSend,
}: {
  draftKey: string;
  placeholder: string;
  disabled?: boolean;
  above?: ReactNode;
  members?: Mentionable[];
  replyTo?: ReplyPreview | null;
  onCancelReply?: () => void;
  uploads?: ReturnType<typeof useAttachmentUpload>;
  onType?: () => void;
  onSend: (text: string, attachmentIds: bigint[]) => unknown;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const index = useEmojiIndex();
  const [text, setText] = useState(() => getDraft(draftKey));
  const [caret, setCaret] = useState(() => getDraft(draftKey).length);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const updateText = (value: string) => {
    setText(value);
    saveDraft(draftKey, value);
  };

  useEffect(() => {
    if (replyTo) area.current?.focus();
  }, [replyTo]);

  useEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, window.innerHeight * 0.3)}px`;
  }, [text]);

  const listId = useId();
  const before = text.slice(0, caret);
  const emojiQuery = PARTIAL.exec(before)?.[2] ?? null;
  const mentionQuery = members.length > 0 ? (MENTION.exec(before)?.[2] ?? null) : null;
  const query = emojiQuery ?? mentionQuery;
  const trigger = emojiQuery !== null ? ":" : "@";
  const suggestions = useMemo<Suggestion[]>(() => {
    if (query === null || `${trigger}${query}` === dismissed) return [];
    if (trigger === "@") {
      const q = query.toLowerCase();
      return members
        .filter(
          (m) => !q || m.username.toLowerCase().startsWith(q) || m.name.toLowerCase().startsWith(q),
        )
        .slice(0, 8)
        .map((m) => ({
          key: m.id,
          insert: `@${m.username}`,
          label: (
            <span className="flex items-center gap-2.5">
              <Avatar userId={m.id} size="xs" />
              <span className="font-medium">{m.name}</span>
            </span>
          ),
          hint: `@${m.username}`,
        }));
    }
    if (!index) return [];
    return searchEmoji(index, query, 8).map((e) => ({
      key: e.hexcode,
      insert: e.unicode,
      label: (
        <span className="flex items-center gap-3">
          <Emoji emoji={e.unicode} size={22} />
          <span className="font-mono text-[13px]">:{e.shortcodes[0] ?? e.label}:</span>
        </span>
      ),
      hint: <span className="capitalize">{e.label}</span>,
    }));
  }, [index, query, trigger, dismissed, members]);
  const selected = Math.min(highlight, Math.max(suggestions.length - 1, 0));

  const replaceBeforeCaret = (from: number, insert: string) => {
    const next = text.slice(0, from) + insert + text.slice(caret);
    const pos = from + insert.length;
    updateText(next);
    setCaret(pos);
    requestAnimationFrame(() => {
      area.current?.focus();
      area.current?.setSelectionRange(pos, pos);
    });
  };

  const accept = (sug: Suggestion) => {
    if (query === null) return;
    replaceBeforeCaret(caret - query.length - 1, `${sug.insert} `);
  };

  const onChange = (value: string, pos: number) => {
    const head = value.slice(0, pos);
    const done = COMPLETE.exec(head);
    const entry = done?.[1] ? index?.byShortcode.get(done[1].toLowerCase()) : undefined;
    if (done && entry) {
      const from = pos - done[0].length;
      const next = value.slice(0, from) + entry.unicode + value.slice(pos);
      const at = from + entry.unicode.length;
      updateText(next);
      setCaret(at);
      requestAnimationFrame(() => area.current?.setSelectionRange(at, at));
      return;
    }
    updateText(value);
    setCaret(pos);
    setDismissed(null);
    setHighlight(0);
    if (value.trim()) onType?.();
  };

  const files = uploads?.files ?? [];
  const busy = sending || (uploads?.busy ?? false);
  const over = text.length - MAX_LENGTH;
  const canSend = !disabled && !busy && over <= 0 && (text.trim().length > 0 || files.length > 0);

  const send = async () => {
    if (!canSend) return;
    setSending(true);
    // INVARIANT: clear before the first await. Anything typed after this belongs to the next message.
    updateText("");
    setCaret(0);
    setDismissed(null);
    let sent = false;
    try {
      const ids = uploads ? await uploads.uploadAll() : [];
      if (!ids) return;
      sent = (await onSend(text.trim(), ids)) !== false;
      if (sent) uploads?.remove(files);
    } finally {
      if (!sent) {
        const restored = restoreDraft(draftKey, text);
        setText(restored);
        setCaret(restored.length);
      }
      setSending(false);
    }
  };

  return (
    <div className="relative shrink-0 px-4 pb-4">
      {suggestions.length > 0 && (
        <div className="animate-in fade-in slide-in-from-bottom-1 absolute right-4 bottom-full left-4 z-30 mb-2 overflow-hidden rounded-xl border border-border bg-popover p-1.5 shadow-2xl shadow-black/40 duration-150">
          <p className="px-2 pt-1 pb-1.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
            {trigger === ":" ? "Emoji matching" : "Members matching"}{" "}
            <span className="text-foreground normal-case">
              {trigger}
              {query}
            </span>
          </p>
          <div role="listbox" id={listId} aria-label="Suggestions">
            {suggestions.map((sug, i) => (
              <button
                key={sug.key}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === selected}
                tabIndex={-1}
                type="button"
                onMouseEnter={() => setHighlight(i)}
                onMouseDown={(ev) => {
                  ev.preventDefault();
                  accept(sug);
                }}
                className={cn(
                  "flex h-9 w-full items-center gap-3 rounded-lg px-2 text-left text-sm",
                  i === selected ? "bg-accent text-foreground" : "text-foreground/80",
                )}
              >
                {sug.label}
                <span className="ml-auto truncate text-xs text-muted-foreground">{sug.hint}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {over > -200 && (
        <p
          role="status"
          className={cn(
            "text-right text-xs",
            over > 0 ? "text-destructive" : "text-muted-foreground",
          )}
        >
          {over > 0 ? `${over} over the limit` : `${-over} left`}
        </p>
      )}
      {above}
      <div className="overflow-hidden rounded-xl border border-border bg-surface-2 transition-colors focus-within:border-brand/50">
        {replyTo && (
          <div className="animate-in fade-in slide-in-from-bottom-1 flex items-center gap-2 border-b border-border bg-surface-1 px-3 py-2 text-xs duration-150">
            <CornerUpLeft className="size-3.5 shrink-0 -scale-x-100 text-brand-text" />
            <span className="shrink-0 text-muted-foreground">
              Replying to <b className="font-semibold text-foreground">{replyTo.name}</b>
            </span>
            <span className="min-w-0 truncate text-muted-foreground/80">
              {replyTo.text || <i>Attachment</i>}
            </span>
            <button
              type="button"
              aria-label="Cancel reply"
              onClick={onCancelReply}
              className="ml-auto grid size-5 shrink-0 place-items-center rounded-full bg-surface-3 text-muted-foreground hover:bg-surface-4 hover:text-foreground"
            >
              <X className="size-3" />
            </button>
          </div>
        )}
        {uploads && (
          <StagedTray
            files={files}
            busy={busy}
            progress={uploads.progress}
            error={uploads.error}
            onRemove={uploads.removeAt}
          />
        )}
        <div className="flex items-end gap-1 p-1.5">
          {uploads && (
            <>
              <input
                ref={fileInput}
                type="file"
                multiple
                hidden
                onChange={(e) => {
                  uploads.add(Array.from(e.target.files ?? []));
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                aria-label="Attach files"
                title="Attach files"
                disabled={disabled || busy}
                onClick={() => fileInput.current?.click()}
                className="grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-50"
              >
                <Plus className="size-5" />
              </button>
            </>
          )}
          <textarea
            ref={area}
            rows={1}
            value={text}
            disabled={disabled}
            placeholder={placeholder}
            aria-label={placeholder}
            aria-autocomplete="list"
            aria-controls={suggestions.length > 0 ? listId : undefined}
            aria-activedescendant={suggestions.length > 0 ? `${listId}-${selected}` : undefined}
            onChange={(e) => onChange(e.target.value, e.target.selectionStart)}
            onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
            onPaste={(e) => {
              const pasted = Array.from(e.clipboardData.files);
              if (pasted.length && uploads) {
                e.preventDefault();
                uploads.add(pasted);
              }
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (suggestions.length > 0) {
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  const d = e.key === "ArrowDown" ? 1 : -1;
                  setHighlight((selected + d + suggestions.length) % suggestions.length);
                  return;
                }
                if ((e.key === "Enter" || e.key === "Tab") && !e.shiftKey) {
                  e.preventDefault();
                  const pick = suggestions[selected];
                  if (pick) accept(pick);
                  return;
                }
                if (e.key === "Escape") {
                  setDismissed(`${trigger}${query ?? ""}`);
                  return;
                }
              }
              if (e.key === "Escape" && replyTo) {
                onCancelReply?.();
                return;
              }
              const mark =
                e.ctrlKey || e.metaKey
                  ? { b: "**", i: "*", e: "`" }[e.key.toLowerCase()]
                  : undefined;
              if (mark) {
                e.preventDefault();
                const el = e.currentTarget;
                const { selectionStart: a, selectionEnd: b } = el;
                onChange(
                  `${text.slice(0, a)}${mark}${text.slice(a, b)}${mark}${text.slice(b)}`,
                  b + mark.length,
                );
                requestAnimationFrame(() => el.setSelectionRange(a + mark.length, b + mark.length));
                return;
              }
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
            className="min-h-9 min-w-0 flex-1 resize-none bg-transparent py-2 text-[15px] outline-none placeholder:text-muted-foreground/70 placeholder-shown:overflow-hidden placeholder-shown:whitespace-nowrap"
          />
          <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label="Emoji"
                disabled={disabled}
                className={cn(
                  "group grid size-9 shrink-0 place-items-center rounded-lg transition-colors",
                  pickerOpen
                    ? "bg-accent text-foreground"
                    : "text-muted-foreground hover:bg-accent hover:text-foreground",
                )}
              >
                <Smile className="size-5 transition-transform group-hover:scale-110" />
              </button>
            </PopoverTrigger>
            <PopoverContent side="top" align="end" sideOffset={10} className="w-auto p-0">
              <EmojiPicker
                onPick={(unicode) => {
                  replaceBeforeCaret(caret, unicode);
                  setPickerOpen(false);
                }}
              />
            </PopoverContent>
          </Popover>
          <button
            type="button"
            aria-label="Send message"
            disabled={!canSend}
            onClick={() => void send()}
            className={cn(
              "grid size-9 shrink-0 place-items-center rounded-lg transition-all",
              canSend
                ? "bg-brand-fill text-white hover:bg-brand-fill/85"
                : "bg-surface-3 text-muted-foreground/50",
            )}
          >
            <ArrowUp className="size-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
