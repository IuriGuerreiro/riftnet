import { invoke, listen, onTexture, type SharedTexture } from "../platform/desktop";
import { qualities, type Quality } from "./streamQuality";

const FIRST_FRAME_MS = 2_000;
const UNWATCHED_FPS = 30;

interface Generator extends MediaStreamTrack {
  writable: WritableStream<VideoFrame>;
}

declare const MediaStreamTrackGenerator: (new (init: { kind: "video" }) => Generator) | undefined;

export interface NativeCapture {
  track: MediaStreamTrack;
  screen: { width: number; height: number };
}

interface SlowCopy {
  track: Generator;
  writer: WritableStreamDefaultWriter<VideoFrame>;
  gap: number;
  next: number;
}

let stopCurrent: (() => void) | null = null;
let currentTrack: MediaStreamTrack | null = null;
let copies: SlowCopy[] = [];
let fullRate = 0;
let rate = 0;
let captureActive = false;
let desiredWatched = true;

export function stopNativeCapture() {
  stopCurrent?.();
}

// INVARIANT: applyConstraints always fails on a generated track, so the Windows app has to skip frames itself.
export function slowCopy(source: MediaStreamTrack, fps: number): MediaStreamTrack {
  if (source !== currentTrack || typeof MediaStreamTrackGenerator !== "function") {
    const track = source.clone();
    void track.applyConstraints({ frameRate: { max: fps } }).catch(() => {});
    return track;
  }
  const track = new MediaStreamTrackGenerator({ kind: "video" });
  copies.push({ track, writer: track.writable.getWriter(), gap: 1e6 / fps, next: 0 });
  return track;
}

function feedCopies(frame: VideoFrame) {
  copies = copies.filter(({ track }) => track.readyState === "live");
  for (const copy of copies) {
    if (frame.timestamp < copy.next - copy.gap / 8 || (copy.writer.desiredSize ?? 1) <= 0) continue;
    const late = frame.timestamp - copy.next > copy.gap;
    copy.next = (late ? frame.timestamp : copy.next) + copy.gap;
    const own = frame.clone();
    copy.writer.write(own).catch(() => own.close());
  }
}

export function setCaptureWatched(watched: boolean) {
  desiredWatched = watched;
  const fps = watched ? fullRate : Math.min(fullRate, UNWATCHED_FPS);
  if (!captureActive || fps === rate) return;
  rate = fps;
  void invoke("display_media_capture_rate", { fps }).catch(() => {});
}

// WARN: Chromium's own capture caps the frame rate; a null result keeps that capture as the fallback.
export async function startNativeCapture(
  quality: Quality,
  onEnded: () => void,
): Promise<NativeCapture | null> {
  stopNativeCapture();
  if (!onTexture || typeof MediaStreamTrackGenerator !== "function") return null;
  const track = new MediaStreamTrackGenerator({ kind: "video" });
  const writer = track.writable.getWriter();
  let unlisten: (() => void) | undefined;
  let first: (arrived: boolean) => void = () => {};
  const started = new Promise<boolean>((resolve) => {
    first = resolve;
  });
  let done = false;
  const stopped = () => done;
  const stop = () => {
    if (done) return;
    done = true;
    if (stopCurrent === stop) {
      stopCurrent = currentTrack = null;
      captureActive = false;
      for (const copy of copies) void copy.writer.close().catch(() => {});
      copies = [];
    }
    first(false);
    unlisten?.();
    track.stop();
    void writer.close().catch(() => {});
    void invoke("display_media_capture_stop").catch(() => {});
  };
  stopCurrent = stop;
  currentTrack = track;
  const { framerate: fps, width, height } = qualities[quality];
  fullRate = rate = fps;
  onTexture((texture: SharedTexture) => {
    if (done) return;
    if (track.readyState === "ended") {
      stop();
      return;
    }
    const encoderBehind = (writer.desiredSize ?? 1) <= 0;
    if (encoderBehind) return;
    const frame = texture.getVideoFrame();
    feedCopies(frame);
    first(true);
    writer.write(frame).catch(() => {
      frame.close();
      if (done) return;
      stop();
      onEnded();
    });
  });

  let timer = 0;
  try {
    unlisten = await listen("display-media://ended", () => {
      stop();
      onEnded();
    });
    if (stopped()) return null;
    const screen = (await invoke("display_media_capture", {
      fps,
      maxPixels: width * height,
    })) as NativeCapture["screen"] | null;
    if (!screen) {
      stop();
      return null;
    }
    captureActive = true;
    setCaptureWatched(desiredWatched);
    timer = window.setTimeout(() => first(false), FIRST_FRAME_MS);
    if (!(await started) || stopped()) {
      stop();
      return null;
    }
    return { track, screen };
  } catch (e) {
    console.warn("native screen capture", e);
    stop();
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}
