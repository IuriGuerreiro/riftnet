import type { Block, Inline } from "@/lib/markdown/parse";

export type ProviderId = "youtube" | "tiktok" | "instagram" | "bilibili" | "x" | "streamable";

export type Shape = "landscape" | "portrait" | "post";

export interface Embed {
  provider: ProviderId;
  url: string;
  id?: string;
  shape: Shape;
  start?: number;
  extra?: string;
}

export const PROVIDERS: Record<ProviderId, { label: string; accent: string; origin: string }> = {
  youtube: { label: "YouTube", accent: "#ff0033", origin: "https://www.youtube-nocookie.com" },
  tiktok: { label: "TikTok", accent: "#25f4ee", origin: "https://www.tiktok.com" },
  instagram: { label: "Instagram", accent: "#e1306c", origin: "https://www.instagram.com" },
  bilibili: { label: "Bilibili", accent: "#00aeec", origin: "https://player.bilibili.com" },
  x: { label: "X", accent: "#e7e9ea", origin: "https://platform.twitter.com" },
  streamable: { label: "Streamable", accent: "#0f90fa", origin: "https://streamable.com" },
};

export const MAX_EMBEDS = 3;

const token = (min: number, max: number) => new RegExp(`^[A-Za-z0-9_-]{${min},${max}}$`);
const digits = (min: number, max: number) => new RegExp(`^\\d{${min},${max}}$`);
const YT_ID = token(11, 11);
const TIKTOK_ID = digits(10, 25);
const SHORT_CODE = token(4, 32);
const IG_CODE = token(5, 64);
const BILI_ID = /^(?:BV[A-Za-z0-9]{10}|av\d{1,12})$/;
const X_USER = token(1, 32);
const X_ID = digits(1, 25);
const STREAMABLE_ID = token(3, 16);

function parseStart(value: string | null): number | undefined {
  if (!value) return;
  if (/^\d+s?$/.test(value)) return Number.parseInt(value, 10) || undefined;
  const parts = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(value);
  if (!parts) return;
  const [, h = "0", m = "0", s = "0"] = parts;
  const seconds = Number(h) * 3600 + Number(m) * 60 + Number(s);
  return seconds > 0 ? seconds : undefined;
}

function startOf(url: URL) {
  const hash = new URLSearchParams(url.hash.slice(1));
  return parseStart(url.searchParams.get("t") ?? url.searchParams.get("start") ?? hash.get("t"));
}

type Match = Omit<Embed, "url" | "provider">;
type Matcher = (host: string, path: Path, url: URL) => Match | undefined;
interface Path {
  n: number;
  a: string;
  b: string;
  c: string;
}

const withStart = (m: Match, start: number | undefined): Match => (start ? { ...m, start } : m);

const MATCHERS: Record<ProviderId, Matcher> = {
  youtube(host, { n, a, b }, url) {
    let id: string | undefined;
    let shape: Shape = "landscape";
    if (host === "youtu.be" && n === 1) id = a;
    else if (["youtube.com", "m.youtube.com", "music.youtube.com"].includes(host)) {
      if (n === 1 && a === "watch") id = url.searchParams.get("v") ?? undefined;
      else if (n === 2 && ["shorts", "embed", "live"].includes(a)) {
        id = b;
        if (a === "shorts") shape = "portrait";
      }
    }
    if (!id || !YT_ID.test(id)) return;
    return withStart({ id, shape }, startOf(url));
  },

  tiktok(host, { n, a, b, c }) {
    if (host === "vm.tiktok.com" || host === "vt.tiktok.com") {
      return n === 1 && SHORT_CODE.test(a) ? { shape: "portrait" } : undefined;
    }
    if (host !== "tiktok.com" && host !== "m.tiktok.com") return;
    if (n === 2 && a === "t" && SHORT_CODE.test(b)) return { shape: "portrait" };
    if (n !== 3 || !TIKTOK_ID.test(c)) return;
    const ok =
      (a.startsWith("@") && (b === "video" || b === "photo")) ||
      (a === "embed" && b === "v2") ||
      (a === "player" && b === "v1");
    return ok ? { id: c, shape: "portrait" } : undefined;
  },

  instagram(host, { n, a, b }) {
    if (host !== "instagram.com" || n !== 2 || !IG_CODE.test(b)) return;
    if (!["reel", "reels", "p", "tv"].includes(a)) return;
    return { id: b, shape: "post", extra: a === "p" ? "p" : "reel" };
  },

  bilibili(host, { n, a, b }, url) {
    if (host === "b23.tv") {
      return n === 1 && SHORT_CODE.test(a) ? { shape: "landscape" } : undefined;
    }
    if (host !== "bilibili.com" && host !== "m.bilibili.com") return;
    if (n !== 2 || a !== "video" || !BILI_ID.test(b)) return;
    const page = url.searchParams.get("p");
    const m: Match = { id: b, shape: "landscape" };
    if (page && /^\d{1,4}$/.test(page) && page !== "1") m.extra = page;
    return withStart(m, startOf(url));
  },

  x(host, { n, a, b, c }) {
    if (!["x.com", "twitter.com", "mobile.twitter.com", "mobile.x.com"].includes(host)) return;
    if (n < 3 || b !== "status" || !X_USER.test(a) || !X_ID.test(c)) return;
    return { id: c, shape: "post" };
  },

  streamable(host, { n, a, b }) {
    if (host !== "streamable.com") return;
    const id = n === 1 ? a : n === 2 && (a === "e" || a === "o") ? b : undefined;
    return id && STREAMABLE_ID.test(id) ? { id, shape: "landscape" } : undefined;
  },
};

export function parseEmbedUrl(href: string): Embed | undefined {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return;
  }
  if ((url.protocol !== "https:" && url.protocol !== "http:") || url.port) return;
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const seg = url.pathname.split("/").filter(Boolean);
  const [a = "", b = "", c = ""] = seg;
  const path = { n: seg.length, a, b, c };
  for (const provider of Object.keys(MATCHERS) as ProviderId[]) {
    const m = MATCHERS[provider](host, path, url);
    if (m) return { provider, url: href, ...m };
  }
}

export const embedKey = (e: Embed) => (e.id ? `${e.provider}:${e.id}` : `${e.provider}@${e.url}`);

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

// INVARIANT: links in code or spoilers never embed; at most MAX_EMBEDS unique embeds, in message order.
export function findEmbeds(blocks: Block[]): Embed[] {
  const hrefs: string[] = [];
  walkBlocks(blocks, hrefs);
  const embeds: Embed[] = [];
  const seen = new Set<string>();
  for (const href of hrefs) {
    const embed = parseEmbedUrl(href);
    if (!embed || seen.has(embedKey(embed))) continue;
    seen.add(embedKey(embed));
    embeds.push(embed);
    if (embeds.length === MAX_EMBEDS) break;
  }
  return embeds;
}

export function localThumbnail(e: Embed): string | undefined {
  if (e.provider === "youtube" && e.id) return `https://i.ytimg.com/vi/${e.id}/hqdefault.jpg`;
}

export function embedUrl(e: Embed & { id: string }): string {
  const q = new URLSearchParams();
  switch (e.provider) {
    case "youtube":
      q.set("autoplay", "1");
      if (e.start) q.set("start", String(e.start));
      return `https://www.youtube-nocookie.com/embed/${e.id}?${q}`;
    case "tiktok":
      q.set("autoplay", "1");
      q.set("music_info", "1");
      q.set("description", "1");
      q.set("rel", "0");
      return `https://www.tiktok.com/player/v1/${e.id}?${q}`;
    case "instagram":
      return `https://www.instagram.com/${e.extra ?? "reel"}/${e.id}/embed/`;
    case "bilibili":
      q.set(e.id.startsWith("av") ? "aid" : "bvid", e.id.startsWith("av") ? e.id.slice(2) : e.id);
      q.set("p", e.extra ?? "1");
      q.set("autoplay", "1");
      q.set("danmaku", "0");
      q.set("high_quality", "1");
      if (e.start) q.set("t", String(e.start));
      return `https://player.bilibili.com/player.html?${q}`;
    case "x":
      q.set("id", e.id);
      q.set("theme", "dark");
      q.set("dnt", "true");
      return `https://platform.twitter.com/embed/Tweet.html?${q}`;
    case "streamable":
      q.set("autoplay", "1");
      return `https://streamable.com/e/${e.id}?${q}`;
  }
}

export function reportedHeight(provider: ProviderId, data: unknown): number | undefined {
  let msg = data;
  if (typeof msg === "string") {
    try {
      msg = JSON.parse(msg);
    } catch {
      return;
    }
  }
  if (!msg || typeof msg !== "object") return;
  let height: unknown;
  if (provider === "x") {
    const embed = (msg as { "twttr.embed"?: { method?: string; params?: { height?: unknown }[] } })[
      "twttr.embed"
    ];
    if (embed?.method === "twttr.private.resize") height = embed.params?.[0]?.height;
  } else if (provider === "instagram") {
    const m = msg as { type?: string; details?: { height?: unknown } };
    if (m.type === "MEASURE") height = m.details?.height;
  }
  return typeof height === "number" && height > 0 && height < 4000 ? Math.ceil(height) : undefined;
}
