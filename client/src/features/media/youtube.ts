import type { Block, Inline } from "@/lib/markdown/parse";

export interface YouTubeVideo {
  id: string;
  start?: number;
}

export const MAX_EMBEDS = 3;

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const WATCH_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
]);
const SHORT_HOSTS = new Set(["youtu.be", "www.youtu.be"]);

function parseStart(value: string | null): number | undefined {
  if (!value) return;
  if (/^\d+s?$/.test(value)) return Number.parseInt(value, 10) || undefined;
  const parts = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(value);
  if (!parts) return;
  const [, h = "0", m = "0", s = "0"] = parts;
  const seconds = Number(h) * 3600 + Number(m) * 60 + Number(s);
  return seconds > 0 ? seconds : undefined;
}

export function parseYouTubeUrl(href: string): YouTubeVideo | undefined {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return;
  const host = url.hostname.toLowerCase();
  const segments = url.pathname.split("/").filter(Boolean);

  let id: string | undefined;
  if (SHORT_HOSTS.has(host)) {
    id = segments.length === 1 ? segments[0] : undefined;
  } else if (WATCH_HOSTS.has(host)) {
    if (segments.length === 1 && segments[0] === "watch")
      id = url.searchParams.get("v") ?? undefined;
    else if (segments.length === 2 && (segments[0] === "shorts" || segments[0] === "embed"))
      id = segments[1];
  }
  if (!id || !VIDEO_ID.test(id)) return;

  const hash = new URLSearchParams(url.hash.slice(1));
  const start = parseStart(
    url.searchParams.get("t") ?? url.searchParams.get("start") ?? hash.get("t"),
  );
  return start ? { id, start } : { id };
}

function walkInline(nodes: Inline[], hrefs: string[]) {
  for (const node of nodes) {
    if (typeof node === "string" || node.kind === "code" || node.kind === "spoiler") continue;
    if (node.kind === "link") hrefs.push(node.href);
    else walkInline(node.children, hrefs);
  }
}

function walkBlocks(blocks: Block[], hrefs: string[]) {
  for (const block of blocks) {
    if (block.kind === "paragraph") walkInline(block.children, hrefs);
    else if (block.kind === "quote") walkBlocks(block.children, hrefs);
    else if (block.kind === "list") for (const item of block.items) walkInline(item, hrefs);
  }
}

// INVARIANT: links in code or spoilers never embed; at most MAX_EMBEDS unique videos, in message order.
export function findYouTubeVideos(blocks: Block[]): YouTubeVideo[] {
  const hrefs: string[] = [];
  walkBlocks(blocks, hrefs);
  const videos: YouTubeVideo[] = [];
  const seen = new Set<string>();
  for (const href of hrefs) {
    const video = parseYouTubeUrl(href);
    if (!video || seen.has(video.id)) continue;
    seen.add(video.id);
    videos.push(video);
    if (videos.length === MAX_EMBEDS) break;
  }
  return videos;
}

export const thumbnailUrl = (id: string) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

export function embedUrl({ id, start }: YouTubeVideo) {
  const params = new URLSearchParams({ autoplay: "1" });
  if (start) params.set("start", String(start));
  return `https://www.youtube-nocookie.com/embed/${id}?${params.toString()}`;
}
