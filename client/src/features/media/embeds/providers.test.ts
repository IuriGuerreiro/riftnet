import { describe, expect, it } from "vitest";

import { parseMarkdown } from "@/lib/markdown/parse";

import { embedUrl, findEmbeds, parseEmbedUrl, reportedHeight } from "./providers";

const ID = "dQw4w9WgXcQ";
const find = (text: string) => findEmbeds(parseMarkdown(text));
const pick = (href: string) => {
  const e = parseEmbedUrl(href);
  return e && { provider: e.provider, id: e.id, shape: e.shape, start: e.start, extra: e.extra };
};

describe("YouTube", () => {
  it.each([
    `https://www.youtube.com/watch?v=${ID}`,
    `https://youtube.com/watch?v=${ID}&list=PL123`,
    `https://m.youtube.com/watch?v=${ID}`,
    `https://music.youtube.com/watch?v=${ID}`,
    `https://youtu.be/${ID}`,
    `https://www.youtube.com/embed/${ID}`,
    `https://www.youtube.com/live/${ID}`,
    `http://www.youtube.com/watch?v=${ID}`,
  ])("accepts %s as landscape", (url) => {
    expect(pick(url)).toMatchObject({ provider: "youtube", id: ID, shape: "landscape" });
  });

  it("shows Shorts as portrait", () => {
    expect(pick(`https://www.youtube.com/shorts/${ID}?feature=share`)).toMatchObject({
      id: ID,
      shape: "portrait",
    });
  });

  it.each([
    "https://www.youtube.com/watch?v=short",
    `https://www.youtube.com/watch?v=${ID}x`,
    "https://youtu.be/",
    `https://youtu.be/${ID}/extra`,
    `https://www.youtube.com/channel/${ID}`,
    `https://evil.com/watch?v=${ID}`,
    `https://youtube.com.evil.com/watch?v=${ID}`,
    `https://youtube.com:8443/watch?v=${ID}`,
    `ftp://youtube.com/watch?v=${ID}`,
    "not a url",
  ])("rejects %s", (url) => {
    expect(parseEmbedUrl(url)).toBeUndefined();
  });

  it("keeps start times", () => {
    expect(pick(`https://youtu.be/${ID}?t=42`)?.start).toBe(42);
    expect(pick(`https://www.youtube.com/watch?v=${ID}&t=1h2m3s`)?.start).toBe(3723);
    expect(pick(`https://www.youtube.com/embed/${ID}?start=15`)?.start).toBe(15);
    expect(pick(`https://www.youtube.com/watch?v=${ID}#t=20`)?.start).toBe(20);
    expect(pick(`https://youtu.be/${ID}?t=0`)?.start).toBeUndefined();
  });

  it("uses the no-cookie player", () => {
    expect(embedUrl({ provider: "youtube", url: "", id: ID, shape: "landscape", start: 90 })).toBe(
      `https://www.youtube-nocookie.com/embed/${ID}?autoplay=1&start=90`,
    );
  });
});

describe("other platforms", () => {
  it.each([
    [
      "https://www.tiktok.com/@scout2015/video/6718335390845095173?lang=en",
      { provider: "tiktok", id: "6718335390845095173", shape: "portrait" },
    ],
    [
      "https://www.tiktok.com/embed/v2/6718335390845095173",
      { provider: "tiktok", id: "6718335390845095173" },
    ],
    ["https://vm.tiktok.com/ZMhvqjqjq/", { provider: "tiktok", id: undefined, shape: "portrait" }],
    ["https://www.tiktok.com/t/ZTabc123/", { provider: "tiktok", id: undefined }],
    [
      "https://www.instagram.com/reels/C5zU3ZpLp3A/?igsh=x",
      { provider: "instagram", id: "C5zU3ZpLp3A", shape: "post", extra: "reel" },
    ],
    ["https://instagram.com/p/C5zU3ZpLp3A/", { provider: "instagram", extra: "p" }],
    [
      "https://www.bilibili.com/video/BV1xx411c7mD/?p=2&t=30",
      { provider: "bilibili", id: "BV1xx411c7mD", extra: "2", start: 30, shape: "landscape" },
    ],
    ["https://m.bilibili.com/video/av170001", { provider: "bilibili", id: "av170001" }],
    ["https://b23.tv/BV1xx411c7mD", { provider: "bilibili", id: undefined }],
    ["https://x.com/jack/status/20", { provider: "x", id: "20", shape: "post" }],
    ["https://twitter.com/jack/status/20/photo/1", { provider: "x", id: "20" }],
    ["https://streamable.com/moo", { provider: "streamable", id: "moo" }],
    ["https://streamable.com/e/moo", { provider: "streamable", id: "moo" }],
  ])("parses %s", (url, expected) => {
    expect(pick(url)).toMatchObject(expected);
  });

  it.each([
    "https://www.tiktok.com/@user",
    "https://www.tiktok.com/@user/video/abc",
    "https://www.instagram.com/someone/",
    "https://www.bilibili.com/video/BV1",
    "https://x.com/jack",
    "https://x.com/i/communities/123",
    "https://vimeo.com/76979871",
    "https://player.vimeo.com/video/76979871",
    "https://streamable.com/",
  ])("rejects %s", (url) => {
    expect(parseEmbedUrl(url)).toBeUndefined();
  });

  it("builds player URLs", () => {
    const base = { url: "", shape: "landscape" as const };
    expect(embedUrl({ ...base, provider: "tiktok", id: "1234567890" })).toMatch(
      /^https:\/\/www\.tiktok\.com\/player\/v1\/1234567890\?autoplay=1/,
    );
    expect(embedUrl({ ...base, provider: "instagram", id: "C5zU3ZpLp3A", extra: "reel" })).toBe(
      "https://www.instagram.com/reel/C5zU3ZpLp3A/embed/",
    );
    expect(embedUrl({ ...base, provider: "bilibili", id: "av170001" })).toContain("aid=170001");
    expect(embedUrl({ ...base, provider: "x", id: "20" })).toBe(
      "https://platform.twitter.com/embed/Tweet.html?id=20&theme=dark&dnt=true",
    );
    expect(embedUrl({ ...base, provider: "streamable", id: "moo" })).toBe(
      "https://streamable.com/e/moo?autoplay=1",
    );
  });
});

describe("findEmbeds", () => {
  it("finds bare and markdown links across platforms", () => {
    const found = find(`look https://youtu.be/${ID} and [this](https://x.com/jack/status/20)`);
    expect(found.map((e) => e.provider)).toEqual(["youtube", "x"]);
  });

  it("finds links in quotes, lists and formatting", () => {
    expect(find(`> **https://youtu.be/${ID}**\n\n- https://streamable.com/moo`)).toHaveLength(2);
  });

  it("ignores links in code and spoilers", () => {
    expect(find(`\`https://youtu.be/${ID}\``)).toEqual([]);
    expect(find("```\nhttps://youtu.be/" + ID + "\n```")).toEqual([]);
    expect(find(`||https://x.com/jack/status/20||`)).toEqual([]);
  });

  it("drops duplicates and caps at 3", () => {
    const text = [
      `https://youtu.be/${ID}`,
      `https://www.youtube.com/watch?v=${ID}&t=5`,
      "https://x.com/jack/status/20",
      "https://twitter.com/jack/status/20",
      "https://streamable.com/moo",
      "https://youtu.be/aqz-KE-bpKQ",
    ].join(" ");
    expect(find(text).map((e) => e.provider)).toEqual(["youtube", "x", "streamable"]);
  });
});

describe("reportedHeight", () => {
  it("reads X resize messages", () => {
    const msg = { "twttr.embed": { method: "twttr.private.resize", params: [{ height: 512.4 }] } };
    expect(reportedHeight("x", msg)).toBe(513);
    expect(reportedHeight("x", JSON.stringify(msg))).toBe(513);
  });

  it("reads Instagram measure messages", () => {
    expect(reportedHeight("instagram", '{"type":"MEASURE","details":{"height":700}}')).toBe(700);
  });

  it("ignores junk and other providers' messages", () => {
    expect(reportedHeight("x", "nope")).toBeUndefined();
    expect(reportedHeight("instagram", { type: "MEASURE", details: { height: 99999 } })).toBe(
      undefined,
    );
    expect(reportedHeight("x", { type: "MEASURE", details: { height: 700 } })).toBeUndefined();
  });
});
