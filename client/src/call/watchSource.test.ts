import { describe, expect, it } from "vitest";

import { parseWatchLink } from "./watchSource";

describe("Watch together links", () => {
  it.each([
    ["www.twitch.tv/Some_Streamer/?ref=share", "twitch:some_streamer", 0],
    ["https://m.twitch.tv/videos/123?t=1h2m3s", "twitch-vod:123", 3723000],
    ["twitch.tv/videos/42?t=45", "twitch-vod:42", 45000],
    ["https://kick.com/A-B_2?foo=bar", "kick:a-b_2", 0],
    ["youtu.be/aqz-KE-bpKQ?t=10", "aqz-KE-bpKQ", 10000],
  ])("normalizes %s", (link, videoId, startMs) => {
    expect(parseWatchLink(link)).toEqual({ videoId, startMs });
  });
  it.each([
    "clips.twitch.tv/a",
    "twitch.tv/user/clip/ABC",
    "twitch.tv/directory",
    "twitch.tv/videos/abc",
    "kick.com/foo/videos/123",
    "kick.com.evil.example/a",
    "https://x@kick.com/foo",
    "kick.com/a%2Fb",
    "kick.com/categories",
    "twitch.tv/foo-bar",
  ])("rejects %s", (link) => expect(parseWatchLink(link)).toBeNull());
});
