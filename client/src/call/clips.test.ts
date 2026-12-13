import { beforeEach, describe, expect, it, vi } from "vitest";

import type { RecorderLike } from "./clipBuffer";
import { configureClipsForTest, useClips } from "./clips";

const recorders: RecorderLike[] = [];
const revoked = vi.fn<(url: string) => void>();

function track(kind = "video") {
  const clones: { stopped: boolean }[] = [];
  const t = {
    kind,
    readyState: "live",
    clone() {
      const c = {
        kind,
        readyState: "live",
        stopped: false,
        stop() {
          c.stopped = true;
          c.readyState = "ended";
        },
        applyConstraints: () => Promise.resolve(),
      };
      clones.push(c);
      return c;
    },
    stop: vi.fn(),
  };
  return { t: t as unknown as MediaStreamTrack, clones, original: t };
}

const upload = vi.hoisted(() =>
  vi.fn<(c: bigint, f: File, p?: (n: number) => void) => Promise<bigint>>(),
);
vi.mock("../api/attachments", () => ({ uploadFile: upload }));

beforeEach(() => {
  useClips.getState().reset();
  recorders.length = 0;
  upload.mockReset();
  configureClipsForTest({
    mimeType: "video/webm",
    timers: { now: () => 0, every: () => () => {} },
    makeRecorder: (_track, mimeType) => {
      const r: RecorderLike = {
        mimeType,
        state: "inactive",
        ondataavailable: null,
        onerror: null,
        start() {
          r.state = "recording";
          r.ondataavailable?.({ data: new Blob(["frame"]) });
        },
        stop() {
          r.state = "inactive";
        },
        requestData() {
          queueMicrotask(() => r.ondataavailable?.({ data: new Blob(["more"]) }));
        },
      };
      recorders.push(r);
      return r;
    },
  });
  revoked.mockReset();
  globalThis.URL.createObjectURL = vi.fn(() => "blob:clip");
  globalThis.URL.revokeObjectURL = revoked;
});

describe("clips store", () => {
  it("is off until the sharer opts in", () => {
    expect(useClips.getState().enabled).toBe(false);
    expect(recorders).toHaveLength(0);
  });

  it("ignores missing or non-video tracks", () => {
    useClips.getState().enable(null);
    useClips.getState().enable(track("audio").t);
    expect(useClips.getState().enabled).toBe(false);
    expect(recorders).toHaveLength(0);
  });

  it("records a clone, never stopping the live share", () => {
    const { t, clones, original } = track();
    useClips.getState().enable(t);
    expect(useClips.getState().enabled).toBe(true);
    expect(clones).toHaveLength(1);
    useClips.getState().disable();
    expect(clones[0]?.stopped).toBe(true);
    expect(original.stop).not.toHaveBeenCalled();
  });

  it("previews then shares a clip to the call chat", async () => {
    useClips.getState().enable(track().t);
    await useClips.getState().capture();
    const p = useClips.getState().preview;
    expect(p?.url).toBe("blob:clip");
    expect(p?.blob.size).toBe("framemore".length);

    upload.mockResolvedValue(77n);
    const send = vi.fn(() => Promise.resolve());
    expect(await useClips.getState().share(9n, send)).toBe(true);
    const [conv, file] = upload.mock.calls[0] ?? [];
    expect(conv).toBe(9n);
    expect(file?.type).toBe("video/webm");
    expect(file?.name).toMatch(/^clip-.*\.webm$/);
    expect(send).toHaveBeenCalledWith(77n);
    expect(useClips.getState().preview).toBeNull();
    expect(revoked).toHaveBeenCalledWith("blob:clip");
  });

  it("keeps the preview when the upload fails", async () => {
    useClips.getState().enable(track().t);
    await useClips.getState().capture();
    upload.mockRejectedValue(new Error("too big"));
    const send = vi.fn(() => Promise.resolve());
    expect(await useClips.getState().share(9n, send)).toBe(false);
    expect(send).not.toHaveBeenCalled();
    expect(useClips.getState().preview).not.toBeNull();
    expect(useClips.getState().error).toBe("too big");
  });

  it("reset on stop drops the buffer and unsent clip", async () => {
    const { t, clones } = track();
    useClips.getState().enable(t);
    await useClips.getState().capture();
    useClips.getState().reset();
    const s = useClips.getState();
    expect(s.enabled).toBe(false);
    expect(s.preview).toBeNull();
    expect(clones[0]?.stopped).toBe(true);
    expect(recorders.every((r) => r.state === "inactive")).toBe(true);
    expect(revoked).toHaveBeenCalledWith("blob:clip");
  });

  it("doesn't send a clip if sharing stopped during upload", async () => {
    useClips.getState().enable(track().t);
    await useClips.getState().capture();
    let finish: (id: bigint) => void = () => {};
    upload.mockReturnValue(new Promise((r) => (finish = r)));
    const send = vi.fn(() => Promise.resolve());
    const pending = useClips.getState().share(9n, send);
    useClips.getState().reset();
    finish(1n);
    expect(await pending).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });
});
