import { invoke, listen, onTexture, type SharedTexture } from "../platform/desktop";

const FIRST_FRAME_MS = 2_000;

interface Generator extends MediaStreamTrack {
  writable: WritableStream<VideoFrame>;
}

declare const MediaStreamTrackGenerator: (new (init: { kind: "video" }) => Generator) | undefined;

export interface NativeCapture {
  track: MediaStreamTrack;
  width: number;
  height: number;
}

let stopCurrent: (() => void) | null = null;

export function stopNativeCapture() {
  stopCurrent?.();
}

// WARN: Chromium's own capture caps the frame rate; a null result keeps that capture as the fallback.
export async function startNativeCapture(
  fps: number,
  onEnded: () => void,
): Promise<NativeCapture | null> {
  stopNativeCapture();
  if (!onTexture || typeof MediaStreamTrackGenerator !== "function") return null;
  const track = new MediaStreamTrackGenerator({ kind: "video" });
  const writer = track.writable.getWriter();
  let unlisten: (() => void) | undefined;
  let first: (size: { width: number; height: number } | null) => void = () => {};
  const started = new Promise<{ width: number; height: number } | null>((resolve) => {
    first = resolve;
  });
  let done = false;
  const stopped = () => done;
  const stop = () => {
    if (done) return;
    done = true;
    if (stopCurrent === stop) stopCurrent = null;
    first(null);
    unlisten?.();
    track.stop();
    void writer.close().catch(() => {});
    void invoke("display_media_capture_stop").catch(() => {});
  };
  stopCurrent = stop;
  onTexture((texture: SharedTexture) => {
    if (done) return;
    if (track.readyState === "ended") {
      stop();
      return;
    }
    // INVARIANT: drop frames while the encoder is behind instead of queueing GPU textures.
    if ((writer.desiredSize ?? 1) <= 0) return;
    const frame = texture.getVideoFrame();
    first({ width: frame.displayWidth, height: frame.displayHeight });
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
    if (stopped() || (await invoke("display_media_capture", { fps })) !== true) {
      stop();
      return null;
    }
    timer = window.setTimeout(() => first(null), FIRST_FRAME_MS);
    const size = await started;
    if (!size || stopped()) {
      stop();
      return null;
    }
    return { track, ...size };
  } catch (e) {
    console.warn("native screen capture", e);
    stop();
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}
