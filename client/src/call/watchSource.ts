import { parseYouTube } from "./youtube";

export function parseWatchLink(input: string) {
  const youtube = parseYouTube(input);
  if (youtube) return youtube;
  const text = input.trim();
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (url.username || url.password || url.port) return null;
  const host = url.hostname.replace(/^(www|m)\./, "");
  const path = url.pathname.replace(/\/$/, "");
  const channel = path.slice(1).toLowerCase();
  if (
    host === "kick.com" &&
    /^[a-z0-9_-]{1,32}$/.test(channel) &&
    !/^(categories|browse|search|following|settings|clips|videos|dashboard)$/.test(channel)
  ) {
    return { videoId: `kick:${channel}`, startMs: 0 };
  }
  if (host !== "twitch.tv") return null;
  const vod = /^\/videos\/(\d{1,20})$/.exec(path);
  if (vod) {
    const t = url.searchParams.get("t") ?? "";
    const parts = /^(?:(\d{1,2})h)?(?:(\d{1,4})m)?(?:(\d{1,6})s?)?$/.exec(t);
    const seconds = parts
      ? Number(parts[1] ?? 0) * 3600 + Number(parts[2] ?? 0) * 60 + Number(parts[3] ?? 0)
      : 0;
    return { videoId: `twitch-vod:${vod[1]}`, startMs: seconds * 1000 };
  }
  if (
    !/^[a-z0-9_]{1,25}$/.test(channel) ||
    /^(directory|videos|clips|settings|downloads|subscriptions|search|following|login|signup|inventory|drops|turbo|wallet)$/.test(
      channel,
    )
  )
    return null;
  return { videoId: `twitch:${channel}`, startMs: 0 };
}

export function isTwitch(id: string) {
  return id.startsWith("twitch:") || id.startsWith("twitch-vod:");
}

export function kickChannel(id: string) {
  return /^kick:([a-z0-9_-]{1,32})$/.exec(id)?.[1];
}
