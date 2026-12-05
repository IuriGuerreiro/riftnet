import { afterEach, describe, expect, it, vi } from "vitest";

import { ElectronUpdate } from "./electronUpdate";

describe("ElectronUpdate", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("turns main-process progress into Tauri-style download events", async () => {
    let progress: ((p: unknown) => void) | undefined;
    const off = vi.fn();
    const invoke = vi.fn(() => {
      progress?.({ transferred: 40, total: 100 });
      progress?.({ transferred: 100, total: 100 });
      return Promise.resolve(null);
    });
    vi.stubGlobal("window", {
      riftnet: {
        invoke,
        on: (_event: string, cb: (p: unknown) => void) => {
          progress = cb;
          return off;
        },
      },
    });

    const events: unknown[] = [];
    const update = new ElectronUpdate({ currentVersion: "0.1.0", version: "0.1.1", body: null });
    await update.downloadAndInstall((e) => events.push(e));

    expect(invoke).toHaveBeenCalledWith("update_install", undefined);
    expect(events).toEqual([
      { event: "Started", data: { contentLength: 100 } },
      { event: "Progress", data: { chunkLength: 40 } },
      { event: "Progress", data: { chunkLength: 60 } },
      { event: "Finished" },
    ]);
    expect(off).toHaveBeenCalledOnce();
  });
});
