import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { attachWatch, detachWatch, showStream } from "./streamWatch";

const page = Object.assign(new EventTarget(), {
  visibilityState: "visible",
  pictureInPictureElement: null as object | null,
});
const show = (state: "visible" | "hidden") => {
  page.visibilityState = state;
  page.dispatchEvent(new Event("visibilitychange"));
};

function connect() {
  const send = vi.fn<(message: string) => void>();
  const channel = { readyState: "open", send } as unknown as RTCDataChannel;
  const watched = vi.fn();
  attachWatch(channel, watched);
  channel.onopen?.(new Event("open"));
  const said = () => send.mock.calls.map(([message]) => message);
  return { channel, watched, said };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("document", page);
  page.visibilityState = "visible";
  page.pictureInPictureElement = null;
});
afterEach(() => {
  detachWatch();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("asks for video only while a stream is on screen", () => {
  const { said } = connect();
  vi.advanceTimersByTime(3_000);
  expect(said()).toEqual(["0"]);
  const hide = showStream();
  expect(said()).toEqual(["0", "1"]);
  show("hidden");
  vi.advanceTimersByTime(3_000);
  expect(said()).toEqual(["0", "1", "0"]);
  show("visible");
  expect(said()).toEqual(["0", "1", "0", "1"]);
  hide();
  vi.advanceTimersByTime(3_000);
  expect(said()).toEqual(["0", "1", "0", "1", "0"]);
});

it("keeps the video through a short switch and only in the stream's own picture-in-picture", () => {
  const { said } = connect();
  const streamVideo = {} as Element;
  const chatVideo = {} as Element;
  const hide = showStream(streamVideo);
  show("hidden");
  vi.advanceTimersByTime(2_000);
  show("visible");
  page.pictureInPictureElement = streamVideo;
  show("hidden");
  vi.advanceTimersByTime(10_000);
  expect(said()).toEqual(["1"]);
  page.pictureInPictureElement = chatVideo;
  page.dispatchEvent(new Event("enterpictureinpicture"));
  vi.advanceTimersByTime(3_000);
  expect(said()).toEqual(["1", "0"]);
  hide();
});

it("sends again if the channel closes while nobody watches", () => {
  const { channel, watched } = connect();
  channel.onmessage?.({ data: "0" } as MessageEvent);
  channel.onclose?.(new Event("close"));
  channel.onmessage?.({ data: "?" } as MessageEvent);
  expect(watched.mock.calls).toEqual([[false], [true]]);
});
