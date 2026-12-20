import { invoke, listen } from "../../platform/desktop";

export interface ElectronUpdateMetadata {
  currentVersion: string;
  version: string;
  body: string | null;
}

type DownloadEvent =
  | { event: "Started"; data: { contentLength?: number } }
  | { event: "Progress"; data: { chunkLength: number } }
  | { event: "Finished" };

export class ElectronUpdate {
  readonly currentVersion: string;
  readonly version: string;
  readonly body?: string;

  constructor(meta: ElectronUpdateMetadata) {
    this.currentVersion = meta.currentVersion;
    this.version = meta.version;
    this.body = meta.body ?? undefined;
  }

  async downloadAndInstall(onEvent?: (e: DownloadEvent) => void): Promise<void> {
    let started = false;
    let last = 0;
    const off = await listen("updates://progress", (payload) => {
      const { transferred, total } = payload as { transferred: number; total: number };
      if (!started) {
        started = true;
        onEvent?.({ event: "Started", data: { contentLength: total } });
      }
      onEvent?.({ event: "Progress", data: { chunkLength: Math.max(0, transferred - last) } });
      last = transferred;
    });
    try {
      await invoke("update_install");
      onEvent?.({ event: "Finished" });
    } finally {
      off();
    }
  }

  close(): Promise<void> {
    return Promise.resolve();
  }
}
