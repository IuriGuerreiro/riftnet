import { describe, expect, it } from "vitest";

import { parseMarkdown } from "@/lib/markdown/parse";

import { embedUrl, findYouTubeVideos, parseYouTubeUrl } from "./youtube";

const ID = "dQw4w9WgXcQ";
const find = (text: string) => findYouTubeVideos(parseMarkdown(text));

describe("parseYouTubeUrl", () => {
  it.each([
    `https://www.youtube.com/watch?v=${ID}`,
    `https://youtube.com/watch?v=${ID}&list=PL123`,
    `https://m.youtube.com/watch?v=${ID}`,
    `https://music.youtube.com/watch?v=${ID}`,
    `https://youtu.be/${ID}`,
    `https://www.youtube.com/shorts/${ID}`,
    `https://www.youtube.com/embed/${ID}`,
    `http://www.youtube.com/watch?v=${ID}`,
  ])("accepts %s", (url) => {
    expect(parseYouTubeUrl(url)).toEqual({ id: ID });
  });

  it.each([
    "https://www.youtube.com/watch?v=short",
    `https://www.youtube.com/watch?v=${ID}x`,
    "https://www.youtube.com/watch?v=dQw4w9WgX!Q",
    "https://youtu.be/",
    `https://youtu.be/${ID}/extra`,
    `https://www.youtube.com/${ID}`,
    `https://www.youtube.com/channel/${ID}`,
    `https://evil.com/watch?v=${ID}`,
    `https://youtube.com.evil.com/watch?v=${ID}`,
    `ftp://youtube.com/watch?v=${ID}`,
    "not a url",
  ])("rejects %s", (url) => {
    expect(parseYouTubeUrl(url)).toBeUndefined();
  });

  it("keeps start times", () => {
    expect(parseYouTubeUrl(`https://youtu.be/${ID}?t=42`)).toEqual({ id: ID, start: 42 });
    expect(parseYouTubeUrl(`https://youtu.be/${ID}?t=42s`)?.start).toBe(42);
    expect(parseYouTubeUrl(`https://www.youtube.com/watch?v=${ID}&t=1h2m3s`)?.start).toBe(3723);
    expect(parseYouTubeUrl(`https://www.youtube.com/watch?v=${ID}&t=1m30s`)?.start).toBe(90);
    expect(parseYouTubeUrl(`https://www.youtube.com/embed/${ID}?start=15`)?.start).toBe(15);
    expect(parseYouTubeUrl(`https://www.youtube.com/watch?v=${ID}#t=20`)?.start).toBe(20);
  });

  it("ignores bad or zero start times", () => {
    expect(parseYouTubeUrl(`https://youtu.be/${ID}?t=abc`)).toEqual({ id: ID });
    expect(parseYouTubeUrl(`https://youtu.be/${ID}?t=0`)).toEqual({ id: ID });
  });
});

describe("findYouTubeVideos", () => {
  it("finds bare and markdown links", () => {
    expect(find(`look https://youtu.be/${ID} and [this](https://youtu.be/aaaaaaaaaaa)`)).toEqual([
      { id: ID },
      { id: "aaaaaaaaaaa" },
    ]);
  });

  it("finds links in quotes, lists and formatting", () => {
    expect(find(`> **https://youtu.be/${ID}**\n\n- https://youtu.be/bbbbbbbbbbb`)).toEqual([
      { id: ID },
      { id: "bbbbbbbbbbb" },
    ]);
  });

  it("ignores links in code and spoilers", () => {
    expect(find(`\`https://youtu.be/${ID}\``)).toEqual([]);
    expect(find("```\nhttps://youtu.be/" + ID + "\n```")).toEqual([]);
    expect(find(`||https://youtu.be/${ID}||`)).toEqual([]);
    expect(find(`||**https://youtu.be/${ID}**||`)).toEqual([]);
  });

  it("drops duplicates and caps at 3", () => {
    const ids = ["aaaaaaaaaaa", "bbbbbbbbbbb", "ccccccccccc", "ddddddddddd"];
    const text = [ID, ID, ...ids].map((id) => `https://youtu.be/${id}`).join(" ");
    expect(find(text).map((v) => v.id)).toEqual([ID, "aaaaaaaaaaa", "bbbbbbbbbbb"]);
  });

  it("treats the same video with another URL form as a duplicate", () => {
    expect(find(`https://youtu.be/${ID} https://www.youtube.com/watch?v=${ID}&t=5`)).toEqual([
      { id: ID },
    ]);
  });
});

describe("embedUrl", () => {
  it("uses the no-cookie host with autoplay and start", () => {
    expect(embedUrl({ id: ID })).toBe(`https://www.youtube-nocookie.com/embed/${ID}?autoplay=1`);
    expect(embedUrl({ id: ID, start: 90 })).toBe(
      `https://www.youtube-nocookie.com/embed/${ID}?autoplay=1&start=90`,
    );
  });
});
