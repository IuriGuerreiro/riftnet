import { platform } from "@/platform";

import { LOAD_FAILED, type YTPlayer, YTState } from "./youtube";

const TAG = "riftnetWatch";
const READY_TIMEOUT_MS = 20_000;

export interface BridgeEvents {
  onReady: () => void;
  onStateChange: (state: number) => void;
  onError: (code: number) => void;
}

export function bridgeUrl(base: string, videoId: string): URL {
  const url = new URL("/watch-embed.html", base);
  url.searchParams.set("v", videoId);
  if (videoId.startsWith("twitch:")) { url.searchParams.set("provider", "twitch"); url.searchParams.set("channel", videoId.slice(7)); }
  else if (videoId.startsWith("twitch-vod:")) { url.searchParams.set("provider", "twitch"); url.searchParams.set("video", videoId.slice(11)); }
  else if (videoId.startsWith("kick:")) { url.searchParams.set("provider", "kick"); url.searchParams.set("channel", videoId.slice(5)); }
  return url;
}

interface BridgeMessage {
  type?: string;
  time?: number;
  duration?: number;
  state?: number;
  code?: number;
}

function readMessage(data: unknown): BridgeMessage | null {
  if (typeof data !== "object" || data === null) return null;
  return (data as Record<string, unknown>)[TAG] === 1 ? data : null;
}

// WARN: app:// sends no referrer and YouTube refuses (error 153); keep the player on an https page.
export class BridgePlayer implements YTPlayer {
  private readonly frame: HTMLIFrameElement;
  private readonly origin: string;
  private time = 0;
  private at = 0;
  private duration = 0;
  private state: number = YTState.UNSTARTED;
  private ready = false;
  private readonly timeout: number;

  constructor(
    mount: HTMLElement,
    videoId: string,
    private readonly events: BridgeEvents,
    base = platform.webUrl,
  ) {
    const url = bridgeUrl(base, videoId);
    this.origin = url.origin;
    this.frame = document.createElement("iframe");
    this.frame.src = url.href;
    this.frame.title = "YouTube player";
    this.frame.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
    this.frame.allowFullscreen = true;
    this.frame.style.border = "0";
    window.addEventListener("message", this.onMessage);
    this.timeout = window.setTimeout(() => {
      if (!this.ready) this.events.onError(LOAD_FAILED);
    }, READY_TIMEOUT_MS);
    mount.replaceWith(this.frame);
  }

  private readonly onMessage = (e: MessageEvent) => {
    if (e.source !== this.frame.contentWindow || e.origin !== this.origin) return;
    const m = readMessage(e.data);
    if (!m) return;
    switch (m.type) {
      case "time":
        this.time = Number(m.time) || 0;
        this.duration = Number(m.duration) || 0;
        this.state = Number(m.state);
        this.at = performance.now();
        break;
      case "state":
        this.events.onStateChange(Number(m.state));
        break;
      case "ready":
        if (this.ready) return;
        this.ready = true;
        window.clearTimeout(this.timeout);
        this.events.onReady();
        break;
      case "error":
        window.clearTimeout(this.timeout);
        this.events.onError(Number(m.code));
        break;
      default:
        break;
    }
  };

  private send(cmd: string, args: Record<string, unknown> = {}) {
    this.frame.contentWindow?.postMessage({ [TAG]: 1, cmd, ...args }, this.origin);
  }

  private setTime(seconds: number) {
    this.time = seconds;
    this.at = performance.now();
  }

  playVideo() {
    this.send("play");
  }

  pauseVideo() {
    this.send("pause");
  }

  seekTo(seconds: number) {
    this.setTime(seconds);
    this.send("seek", { seconds });
  }

  loadVideoById(o: { videoId: string; startSeconds?: number }) {
    this.setTime(o.startSeconds ?? 0);
    this.send("load", { videoId: o.videoId, seconds: o.startSeconds ?? 0 });
  }

  cueVideoById(o: { videoId: string; startSeconds?: number }) {
    this.setTime(o.startSeconds ?? 0);
    this.send("cue", { videoId: o.videoId, seconds: o.startSeconds ?? 0 });
  }

  getCurrentTime(): number {
    if (this.state !== YTState.PLAYING) return this.time;
    return this.time + (performance.now() - this.at) / 1000;
  }

  getDuration(): number {
    return this.duration;
  }

  getPlayerState(): number {
    return this.state;
  }

  setVolume(volume: number) {
    this.send("volume", { volume });
  }

  mute() {
    this.send("mute");
  }

  unMute() {
    this.send("unmute");
  }

  destroy() {
    window.clearTimeout(this.timeout);
    window.removeEventListener("message", this.onMessage);
    this.frame.remove();
  }
}
