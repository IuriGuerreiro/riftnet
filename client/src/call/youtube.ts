import { parseEmbedUrl } from "@/features/media/embeds/providers";

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

export interface YouTubeLink {
  videoId: string;
  startMs: number;
}

export function parseYouTube(input: string): YouTubeLink | null {
  const text = input.trim();
  if (VIDEO_ID.test(text)) return { videoId: text, startMs: 0 };
  const href = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`;
  const embed = parseEmbedUrl(href);
  if (embed?.provider !== "youtube" || !embed.id) return null;
  return { videoId: embed.id, startMs: (embed.start ?? 0) * 1000 };
}

export function formatTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

export const LOAD_FAILED = -1;

export const YTState = {
  UNSTARTED: -1,
  ENDED: 0,
  PLAYING: 1,
  PAUSED: 2,
  BUFFERING: 3,
  CUED: 5,
} as const;

export interface YTPlayer {
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  loadVideoById(o: { videoId: string; startSeconds?: number }): void;
  cueVideoById(o: { videoId: string; startSeconds?: number }): void;
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  setVolume(volume: number): void;
  mute(): void;
  unMute(): void;
  destroy(): void;
}

export function playerErrorText(code: number): string {
  switch (code) {
    case LOAD_FAILED:
      return "Couldn't load the YouTube player. Check your connection.";
    case 2:
      return "That video link isn't valid.";
    case 100:
      return "This video was removed or is private.";
    case 101:
    case 150:
      return "The owner doesn't allow this video to play outside YouTube.";
    case 153:
      return "YouTube refused to play here (missing referrer).";
    default:
      return "YouTube couldn't play this video.";
  }
}
