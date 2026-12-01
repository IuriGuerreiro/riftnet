import { ExternalLink, Play } from "lucide-react";
import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react";

import { type EmbedPreview, useEmbedPreview } from "@/api/embeds";
import { parseMarkdown } from "@/lib/markdown/parse";
import { cn } from "@/lib/utils";

import {
  type Embed,
  embedKey,
  embedUrl,
  findEmbeds,
  localThumbnail,
  parseEmbedUrl,
  type ProviderId,
  PROVIDERS,
  reportedHeight,
  type Shape,
} from "./providers";

const FRAME: Record<Shape, string> = {
  landscape: "aspect-video w-[480px]",
  portrait: "aspect-[9/16] w-[300px]",
  post: "w-[420px]",
};

const START_HEIGHT: Partial<Record<ProviderId, number>> = { x: 280, instagram: 640 };

function resolve(embed: Embed, preview: EmbedPreview | undefined): Embed | undefined {
  if (embed.id) return embed;
  const next = preview && parseEmbedUrl(preview.url);
  return next?.id && next.provider === embed.provider ? next : undefined;
}

function handleOf(embed: Embed, preview: EmbedPreview | undefined) {
  if (preview?.author) return preview.author;
  const first = (preview?.url ?? embed.url).split("/")[3];
  return first?.startsWith("@") && first !== "@_" ? first : undefined;
}

function PlayingFrame({ embed }: { embed: Embed & { id: string } }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const post = embed.shape === "post";
  const [height, setHeight] = useState<number>(START_HEIGHT[embed.provider] ?? 360);

  useEffect(() => {
    if (!post) return;
    const origin = PROVIDERS[embed.provider].origin;
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== origin || e.source !== ref.current?.contentWindow) return;
      const h = reportedHeight(embed.provider, e.data);
      if (h) setHeight(h);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [post, embed.provider]);

  return (
    <iframe
      ref={ref}
      src={embedUrl(embed)}
      title={`${PROVIDERS[embed.provider].label} embed`}
      allow="autoplay; encrypted-media; picture-in-picture; fullscreen; clipboard-write"
      allowFullScreen
      referrerPolicy="strict-origin-when-cross-origin"
      style={post ? { height } : undefined}
      className={cn("block size-full border-0", !post && "absolute inset-0")}
    />
  );
}

function Poster({
  embed,
  preview,
  onPlay,
}: {
  embed: Embed;
  preview: EmbedPreview | undefined;
  onPlay: () => void;
}) {
  const { label, accent } = PROVIDERS[embed.provider];
  const post = embed.shape === "post";
  const thumb = preview?.thumbnail_url ?? localThumbnail(embed);
  const [broken, setBroken] = useState(false);
  const showThumb = thumb && !broken;
  const handle = handleOf(embed, preview);
  const heading = preview?.title ?? (post ? undefined : handle);
  const body = preview?.text;

  return (
    <button
      type="button"
      aria-label={post ? `Load ${label} post` : `Play ${label} video`}
      onClick={onPlay}
      style={{ "--accent": accent } as CSSProperties}
      className={cn(
        "group/embed text-left outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-inset",
        post ? "relative flex min-h-[148px] w-full flex-col gap-3 p-4" : "absolute inset-0",
      )}
    >
      {showThumb ? (
        <img
          src={thumb}
          alt=""
          loading="lazy"
          draggable={false}
          referrerPolicy="no-referrer"
          onError={() => setBroken(true)}
          className="absolute inset-0 size-full object-cover transition-[filter] duration-300 group-hover/embed:brightness-110"
        />
      ) : (
        <span
          aria-hidden
          className="absolute inset-0 bg-[radial-gradient(120%_80%_at_0%_0%,color-mix(in_oklab,var(--accent)_22%,transparent),transparent_60%),radial-gradient(90%_70%_at_100%_100%,color-mix(in_oklab,var(--accent)_12%,transparent),transparent_70%)]"
        />
      )}

      {post ? (
        <>
          <span className="relative flex items-center gap-2 text-xs font-semibold text-white/80">
            <span className="size-2 rounded-full bg-[var(--accent)]" />
            {label}
            {handle && <span className="font-medium text-white/50">· {handle}</span>}
          </span>
          {(body ?? heading) && (
            <span className="relative line-clamp-6 text-sm leading-relaxed whitespace-pre-line text-white/90">
              {body ?? heading}
            </span>
          )}
          <span className="relative mt-auto inline-flex items-center gap-1.5 self-start rounded-full bg-white/8 px-3 py-1.5 text-xs font-semibold text-white ring-1 ring-white/10 transition-colors group-hover/embed:bg-white/14">
            <ExternalLink className="size-3.5" />
            Show post
          </span>
        </>
      ) : (
        <>
          <span className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-black/35" />
          <span className="absolute inset-0 grid place-items-center">
            <span className="grid size-14 place-items-center rounded-full bg-black/55 text-white shadow-xl ring-1 ring-white/15 backdrop-blur-md transition-transform group-hover/embed:scale-110">
              <Play className="ml-0.5 size-6 fill-white" />
            </span>
          </span>
          <span className="pointer-events-none absolute top-0 left-0 flex items-center gap-2 p-3 text-xs font-semibold text-white/90">
            <span className="size-2 rounded-full bg-[var(--accent)]" />
            {label}
          </span>
          {heading && (
            <span className="pointer-events-none absolute right-0 bottom-0 left-0 line-clamp-2 p-3 text-sm font-semibold text-white drop-shadow">
              {heading}
            </span>
          )}
        </>
      )}
    </button>
  );
}

function LinkEmbed({ embed }: { embed: Embed }) {
  const preview = useEmbedPreview(embed.url);
  const resolved = resolve(embed, preview.data);
  const [playing, setPlaying] = useState(false);

  if (!resolved) return null;
  const shape = resolved.shape;
  return (
    <div
      className={cn(
        "relative max-w-full overflow-hidden rounded-xl border border-white/5 bg-black",
        FRAME[shape],
      )}
    >
      {playing && resolved.id ? (
        <PlayingFrame embed={{ ...resolved, id: resolved.id }} />
      ) : (
        <Poster embed={resolved} preview={preview.data} onPlay={() => setPlaying(true)} />
      )}
    </div>
  );
}

export function LinkEmbeds({ text }: { text: string }) {
  const embeds = useMemo(() => findEmbeds(parseMarkdown(text)), [text]);
  if (embeds.length === 0) return null;
  return (
    <div className="mt-2 flex flex-col items-start gap-2">
      {embeds.map((e) => (
        <LinkEmbed key={embedKey(e)} embed={e} />
      ))}
    </div>
  );
}
