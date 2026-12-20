/* eslint-disable react-x/no-array-index-key -- The rendered tree remounts whenever the message text changes. */
import { Check, Copy } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";

import { EmojiText } from "@/features/emoji/EmojiText";

import { type Block, type Inline, parseMarkdown } from "../lib/markdown/parse";

const MENTION = /((?<![\w@.])@[\w]+(?:\.[\w]+)*)/g;

function Text({ text }: { text: string }) {
  return (
    <EmojiText
      text={text}
      renderText={(chunk, key) =>
        chunk.split(MENTION).map((part, i) =>
          i % 2 === 1 ? (
            <span
              key={`${key}-${i}`}
              className="rounded bg-brand/20 px-0.5 font-medium text-brand-text"
            >
              {part}
            </span>
          ) : (
            part
          ),
        )
      }
    />
  );
}

function Spoiler({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState(false);
  if (shown) return <span className="rounded bg-white/10 px-0.5">{children}</span>;
  return (
    <button
      type="button"
      aria-expanded={false}
      onClick={() => setShown(true)}
      className="rounded bg-surface-4 px-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-surface-4/80 hover:text-foreground"
    >
      Show spoiler
    </button>
  );
}

function CodeBlock({ language, text }: { language: string; text: string }) {
  const [highlighted, setHighlighted] = useState<ReactNode>(text);
  const [copy, setCopy] = useState<"idle" | "done" | "failed">("idle");

  useEffect(() => {
    if (!language || !text) return;
    let active = true;
    void import("../lib/markdown/highlight")
      .then(({ highlight }) => {
        if (active) setHighlighted(highlight(language, text));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [language, text]);

  useEffect(() => {
    if (copy === "idle") return;
    const timer = setTimeout(() => setCopy("idle"), 1400);
    return () => clearTimeout(timer);
  }, [copy]);

  return (
    <div className="my-1.5 max-w-[680px] overflow-hidden rounded-lg border border-border bg-ink whitespace-normal">
      <div className="flex h-8 items-center justify-between border-b border-border bg-surface-1 px-3 text-xs">
        <span className="font-mono text-muted-foreground">{language || "text"}</span>
        <button
          type="button"
          onClick={() =>
            void navigator.clipboard.writeText(text).then(
              () => setCopy("done"),
              () => setCopy("failed"),
            )
          }
          className="flex items-center gap-1 rounded px-1.5 py-0.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          {copy === "done" ? (
            <Check className="size-3.5 text-success" />
          ) : (
            <Copy className="size-3.5" />
          )}
          {copy === "done" ? "Copied" : copy === "failed" ? "Copy failed" : "Copy"}
        </button>
      </div>
      <pre className="message-code overflow-x-auto p-3 font-mono text-[13px] leading-relaxed whitespace-pre">
        <code>{highlighted}</code>
      </pre>
    </div>
  );
}

function renderInline(nodes: Inline[]): ReactNode {
  return nodes.map((node, index) => {
    if (typeof node === "string") return <Text key={index} text={node} />;
    switch (node.kind) {
      case "code":
        return (
          <code
            key={index}
            className="rounded-md bg-surface-3 px-1.5 py-0.5 font-mono text-[0.85em] text-foreground"
          >
            {node.text}
          </code>
        );
      case "link":
        return (
          <a
            key={index}
            href={node.href}
            target="_blank"
            rel="noreferrer noopener"
            className="text-sky-400 hover:underline"
          >
            {node.text}
          </a>
        );
      case "spoiler":
        return <Spoiler key={index}>{renderInline(node.children)}</Spoiler>;
      case "strong":
        return (
          <strong key={index} className="font-semibold text-foreground">
            {renderInline(node.children)}
          </strong>
        );
      case "em":
        return <em key={index}>{renderInline(node.children)}</em>;
      case "del":
        return (
          <del key={index} className="text-muted-foreground">
            {renderInline(node.children)}
          </del>
        );
    }
  });
}

const headings = {
  1: { Tag: "h1", className: "mt-2 mb-1 text-2xl" },
  2: { Tag: "h2", className: "mt-2 mb-1 text-xl" },
  3: { Tag: "h3", className: "mt-1.5 mb-0.5 text-base" },
} as const;

function renderBlocks(blocks: Block[]): ReactNode {
  return blocks.map((block, index) => {
    switch (block.kind) {
      case "paragraph":
        return <p key={index}>{renderInline(block.children)}</p>;
      case "heading": {
        const { Tag, className } = headings[block.level];
        return (
          <Tag
            key={index}
            className={`${className} font-display leading-snug font-bold text-foreground`}
          >
            {renderInline(block.children)}
          </Tag>
        );
      }
      case "code":
        return <CodeBlock key={index} language={block.language} text={block.text} />;
      case "quote":
        return (
          <blockquote
            key={index}
            className="my-0.5 border-l-[3px] border-surface-4 pl-3 text-foreground/80"
          >
            {renderBlocks(block.children)}
          </blockquote>
        );
      case "list": {
        const items = block.items.map((item, itemIndex) => (
          <li key={itemIndex}>{renderInline(item)}</li>
        ));
        return block.start === null ? (
          <ul key={index} className="my-0.5 list-disc pl-5 marker:text-muted-foreground">
            {items}
          </ul>
        ) : (
          <ol
            key={index}
            start={block.start}
            className="my-0.5 list-decimal pl-5 marker:text-muted-foreground"
          >
            {items}
          </ol>
        );
      }
    }
  });
}

export function Markdown({ text, suffix }: { text: string; suffix?: ReactNode }) {
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  const last = blocks.at(-1);
  const inlineSuffix = suffix !== undefined && last?.kind === "paragraph";
  return (
    <div key={text} className="space-y-0.5 break-words">
      {renderBlocks(inlineSuffix ? blocks.slice(0, -1) : blocks)}
      {inlineSuffix && (
        <p>
          {renderInline(last.children)}
          {suffix}
        </p>
      )}
      {!inlineSuffix && suffix}
    </div>
  );
}
