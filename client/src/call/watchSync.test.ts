import { describe, expect, it } from "vitest";

import {
  anchorFrom,
  isStale,
  isUserSeek,
  needsResync,
  SEEK_JUMP_PAUSED_MS,
  SEEK_JUMP_PLAYING_MS,
  targetMs,
  type WatchTiming,
} from "./watchSync";
import { formatTime, parseYouTube } from "./youtube";

describe("parseYouTube", () => {
  it.each([
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", 0],
    ["youtube.com/watch?v=dQw4w9WgXcQ&list=PL123", 0],
    ["https://m.youtube.com/watch?v=dQw4w9WgXcQ&t=90", 90_000],
    ["https://youtu.be/dQw4w9WgXcQ?t=1m30s", 90_000],
    ["https://www.youtube.com/shorts/dQw4w9WgXcQ", 0],
    ["https://www.youtube.com/embed/dQw4w9WgXcQ?start=42", 42_000],
    ["https://www.youtube.com/live/dQw4w9WgXcQ", 0],
    ["https://music.youtube.com/watch?v=dQw4w9WgXcQ", 0],
    ["dQw4w9WgXcQ", 0],
  ])("reads %s", (url, startMs) => {
    expect(parseYouTube(url)).toEqual({ videoId: "dQw4w9WgXcQ", startMs });
  });

  it.each([
    "",
    "hello",
    "https://vimeo.com/123456",
    "https://www.youtube.com/watch?v=short",
    "https://evil.com/watch?v=dQw4w9WgXcQ",
    "https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ",
    "javascript:alert(1)//youtube.com/watch?v=dQw4w9WgXcQ",
    "https://www.youtube.com/channel/UCabcdefghij",
  ])("rejects %s", (url) => {
    expect(parseYouTube(url)).toBeNull();
  });

  it("reads start times", () => {
    expect(parseYouTube("https://youtu.be/dQw4w9WgXcQ?t=75s")?.startMs).toBe(75_000);
    expect(parseYouTube("https://youtu.be/dQw4w9WgXcQ?t=1h2m3s")?.startMs).toBe(3_723_000);
    expect(parseYouTube("https://youtu.be/dQw4w9WgXcQ?t=junk")?.startMs).toBe(0);
  });

  it("formats times", () => {
    expect(formatTime(5_000)).toBe("0:05");
    expect(formatTime(754_000)).toBe("12:34");
    expect(formatTime(3_723_000)).toBe("1:02:03");
  });
});

describe("sync math", () => {
  const state = (playing: boolean): WatchTiming => ({
    id: 7n,
    videoId: "dQw4w9WgXcQ",
    playing,
    positionMs: 10_000n,
    updatedAtMs: 1_000_000n,
    serverNowMs: 1_002_000n,
  });

  it("adds server-side time since the action while playing", () => {
    const a = anchorFrom(state(true), 500);
    expect(a.positionMs).toBe(12_000);
    expect(targetMs(a, 1_500)).toBe(13_000);
  });

  it("stays put while paused", () => {
    const a = anchorFrom(state(false), 500);
    expect(a.positionMs).toBe(10_000);
    expect(targetMs(a, 60_000)).toBe(10_000);
  });

  it("never goes backwards on clock skew", () => {
    const skewed = state(true);
    skewed.serverNowMs = 999_000n;
    expect(anchorFrom(skewed, 0).positionMs).toBe(10_000);
  });

  it("tells a user seek from normal playback", () => {
    expect(isUserSeek(10_000, 0, true, 10_500, 500)).toBe(false);
    expect(isUserSeek(10_000, 0, true, 10_500 + SEEK_JUMP_PLAYING_MS + 1, 500)).toBe(true);
    expect(isUserSeek(10_000, 0, true, 5_000, 500)).toBe(true);
    expect(isUserSeek(10_000, 0, false, 10_000, 5_000)).toBe(false);
    expect(isUserSeek(10_000, 0, false, 10_000 + SEEK_JUMP_PAUSED_MS + 1, 5_000)).toBe(true);
  });

  it("resyncs only on real drift and not at the very end", () => {
    expect(needsResync(10_000, 11_000, 60_000)).toBe(false);
    expect(needsResync(10_000, 12_000, 60_000)).toBe(true);
    expect(needsResync(10_000, 59_500, 60_000)).toBe(false);
    expect(needsResync(10_000, 12_000, 0)).toBe(true);
  });

  it("drops updates older than the last one seen", () => {
    expect(isStale(5n, 7n)).toBe(true);
    expect(isStale(7n, 7n)).toBe(false);
    expect(isStale(8n, 7n)).toBe(false);
    expect(isStale(1n, undefined)).toBe(false);
  });
});
