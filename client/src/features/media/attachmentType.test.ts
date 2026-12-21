import { expect, it } from "vitest";

import { attachmentType } from "./attachmentType";

it.each([
  ["image/jpeg", "photo.JPG", "image"],
  ["IMAGE/PNG", "photo.png", "image"],
  ["video/webm; codecs=vp9", "game.webm", "video"],
  ["video/mp4", "clip.mp4", "video"],
  ["audio/mpeg", "music.mp3", "file"],
  ["application/zip", "archive.zip", "file"],
  ["application/octet-stream", "photo.jpg", "file"],
  ["image/png", "photo.png.exe", "file"],
  ["video/mp4", "clip.html", "file"],
  ["image/svg+xml", "drawing.svg", "file"],
  ["video/", "movie.mp4", "file"],
  ["", "unknown", "file"],
])("classifies %s named %s as %s", (contentType, filename, type) => {
  expect(attachmentType({ contentType, filename })).toBe(type);
});
