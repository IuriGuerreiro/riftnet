import { Download, FileArchive, FileText, Film, ImageIcon, LoaderCircle } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { downloadFile, previewUrl } from "@/api/attachments";
import { SafetyWarning } from "@/components/SafetyWarning";
import { IconButton } from "@/components/ui/button";
import type { Attachment } from "@/gen/v1/messages_pb";
import { cn } from "@/lib/utils";

import { attachmentType } from "./attachmentType";
import { formatBytes } from "./format";
import { Lightbox, type Viewable } from "./Lightbox";
import { MediaImage } from "./MediaImage";
import { VideoPlayer } from "./VideoPlayer";

function useDownload(a: Attachment) {
  const [state, setState] = useState<"idle" | "busy" | "error">("idle");
  const [error, setError] = useState("");
  const run = async () => {
    setState("busy");
    try {
      await downloadFile(a.id, a.filename, a.blake3);
      setState("idle");
    } catch (e) {
      setError((e as Error).message);
      setState("error");
    }
  };
  return { state, error, run };
}

// WARN: preview links last 1h. On failure fetch one fresh link, then fall back to the file card.
function usePreview(a: Attachment) {
  const [now] = useState(() => Date.now());
  const [src, setSrc] = useState(a.previewUrl);
  const [broken, setBroken] = useState(false);
  const [retried, setRetried] = useState(false);
  const usable = !!src && !broken && Number(a.expiresAt) > now;
  const onError = async () => {
    if (retried) {
      setBroken(true);
      return;
    }
    setRetried(true);
    try {
      setSrc(await previewUrl(a.id));
    } catch {
      setBroken(true);
    }
  };
  return { src, usable, onError };
}

function FileIcon({ name }: { name: string }) {
  if (/\.(zip|rar|7z|tar|gz)$/i.test(name)) return <FileArchive className="size-5" />;
  if (/\.(mp4|mov|webm|mkv)$/i.test(name)) return <Film className="size-5" />;
  if (/\.(png|jpe?g|webp|gif)$/i.test(name)) return <ImageIcon className="size-5" />;
  return <FileText className="size-5" />;
}

export function FileCard({ a }: { a: Attachment }) {
  const [now] = useState(() => Date.now());
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);
  const warn = attachmentType(a) === "file";
  const expired = Number(a.expiresAt) <= now;
  const download = useDownload(a);
  return (
    <div
      className={cn(
        "flex w-[360px] max-w-full items-center gap-3 rounded-xl border border-border bg-surface-1 p-3",
        expired && "opacity-60",
      )}
    >
      <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-brand/15 text-brand-text">
        <FileIcon name={a.filename} />
      </span>
      <div className="min-w-0 flex-1">
        <p
          className={cn("truncate text-sm font-medium text-brand-text", expired && "line-through")}
        >
          {a.filename}
        </p>
        <p className="text-xs text-muted-foreground" title={download.error || undefined}>
          {expired
            ? "Expired"
            : download.state === "busy"
              ? "Downloading…"
              : download.state === "error"
                ? "Download failed"
                : formatBytes(Number(a.size))}
        </p>
      </div>
      <IconButton
        disabled={expired || download.state === "busy"}
        aria-haspopup={warn ? "dialog" : undefined}
        onClick={(event) => {
          if (warn) setTrigger(event.currentTarget);
          else void download.run();
        }}
        label={`Download ${a.filename}`}
        title={expired ? "Attachment expired" : "Download"}
        className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
      >
        {download.state === "busy" ? (
          <LoaderCircle className="size-4 animate-spin" />
        ) : (
          <Download className="size-4" />
        )}
      </IconButton>
      {trigger && (
        <SafetyWarning
          title="Download this file?"
          description="Files can contain harmful software. Only download this file if you trust the sender and were expecting it."
          trigger={trigger}
          onClose={() => setTrigger(null)}
          onConfirm={() => void download.run()}
          action={
            <>
              <Download />
              Download
            </>
          }
        >
          <FileIcon name={a.filename} />
          <div className="min-w-0">
            <p dir="ltr" className="text-sm font-semibold text-foreground [overflow-wrap:anywhere]">
              {a.filename.replaceAll(/\p{Bidi_Control}/gu, "")}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">{formatBytes(Number(a.size))}</p>
          </div>
        </SafetyWarning>
      )}
    </div>
  );
}

function VideoAttachment({ a }: { a: Attachment }) {
  const preview = usePreview(a);
  const download = useDownload(a);
  if (!preview.usable) return <FileCard a={a} />;
  return (
    <VideoPlayer
      url={preview.src}
      name={a.filename}
      size={Number(a.size)}
      onDownload={() => void download.run()}
    />
  );
}

function Tile({
  a,
  onOpen,
  onSrc,
  className,
  more,
}: {
  a: Attachment;
  onOpen: () => void;
  onSrc: (id: string, src: string | null) => void;
  className?: string;
  more?: number;
}) {
  const preview = usePreview(a);
  const id = a.id.toString();
  const src = preview.usable ? preview.src : null;
  useEffect(() => onSrc(id, src), [onSrc, id, src]);
  if (!src) return <FileCard a={a} />;
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`Open ${a.filename}`}
      className={cn("group/tile relative overflow-hidden bg-surface-2", className)}
    >
      <MediaImage
        src={src}
        alt={a.filename}
        loading="lazy"
        draggable={false}
        onError={() => void preview.onError()}
        className="size-full object-cover transition-[transform,filter] duration-300 group-hover/tile:scale-[1.03] group-hover/tile:brightness-110"
      />
      {more ? (
        <span className="absolute inset-0 grid place-items-center bg-black/55 text-2xl font-semibold text-white">
          +{more}
        </span>
      ) : null}
    </button>
  );
}

const LAYOUTS: Record<number, string[]> = {
  2: ["col-span-3 row-span-2", "col-span-3 row-span-2"],
  3: ["col-span-4 row-span-2", "col-span-2", "col-span-2"],
  4: ["col-span-3", "col-span-3", "col-span-3", "col-span-3"],
  5: ["col-span-3", "col-span-3", "col-span-2", "col-span-2", "col-span-2"],
};

function Gallery({
  items,
  authorId,
  time,
}: {
  items: Attachment[];
  authorId: bigint;
  time: string;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [srcs, setSrcs] = useState<Record<string, string>>({});
  const onSrc = useCallback((id: string, src: string | null) => {
    setSrcs((cur) => {
      if ((cur[id] ?? null) === src) return cur;
      if (src) return { ...cur, [id]: src };
      return Object.fromEntries(Object.entries(cur).filter(([key]) => key !== id));
    });
  }, []);
  const viewable = items.flatMap((a): (Viewable & { id: string })[] => {
    const url = srcs[a.id.toString()];
    return url
      ? [
          {
            id: a.id.toString(),
            url,
            name: a.filename,
            size: Number(a.size),
            onDownload: () => void downloadFile(a.id, a.filename, a.blake3),
          },
        ]
      : [];
  });
  const first = items[0];
  if (!first) return null;

  const shown = items.slice(0, 5);
  const extra = items.length - shown.length;
  const spans = LAYOUTS[shown.length] ?? [];
  const start = viewable.findIndex((v) => v.id === open);

  return (
    <>
      {items.length === 1 ? (
        <Tile
          a={first}
          onSrc={onSrc}
          onOpen={() => setOpen(first.id.toString())}
          className="max-w-[440px] rounded-xl border border-white/5 [&_img]:max-h-[340px] [&_img]:w-auto"
        />
      ) : (
        <div className="grid w-[440px] max-w-full auto-rows-[130px] grid-cols-6 gap-1 overflow-hidden rounded-xl">
          {shown.map((a, i) => (
            <Tile
              key={a.id.toString()}
              a={a}
              onSrc={onSrc}
              onOpen={() => setOpen(a.id.toString())}
              className={spans[i]}
              more={i === shown.length - 1 && extra > 0 ? extra : undefined}
            />
          ))}
        </div>
      )}
      {start >= 0 && (
        <Lightbox
          items={viewable}
          start={start}
          author={authorId}
          time={time}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
}

export function Attachments({
  items,
  authorId,
  time,
}: {
  items: Attachment[];
  authorId: bigint;
  time: string;
}) {
  const images = items.filter((a) => attachmentType(a) === "image");
  return (
    <div className="mt-2 flex flex-col items-start gap-2">
      {images.length > 0 && <Gallery items={images} authorId={authorId} time={time} />}
      {items.map((a) => {
        const type = attachmentType(a);
        if (type === "image") return null;
        return type === "video" ? (
          <VideoAttachment key={a.id.toString()} a={a} />
        ) : (
          <FileCard key={a.id.toString()} a={a} />
        );
      })}
    </div>
  );
}
