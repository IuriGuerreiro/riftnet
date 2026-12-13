import { create } from "zustand";

import { uploadFile } from "../api/attachments";
import { useAudioSettings } from "./audioPreferences";
import {
  type Clip,
  ClipBuffer,
  type ClipBufferOptions,
  clipBufferOptions,
  clipFileName,
} from "./clipBuffer";

export interface ClipPreview extends Clip {
  url: string;
  takenAt: Date;
}

interface ClipsState {
  enabled: boolean;
  capturing: boolean;
  preview: ClipPreview | null;
  uploading: string | null;
  error: string | null;
  enable: (screenTrack: MediaStreamTrack | null) => void;
  disable: () => void;
  capture: () => Promise<void>;
  discard: () => void;
  share: (
    conversationId: bigint,
    send: (attachmentId: bigint) => Promise<unknown>,
  ) => Promise<boolean>;
  reset: () => void;
}

const CLIP_FPS = 30;

let buffer: ClipBuffer | null = null;
let generation = 0;
let testOptions: ClipBufferOptions | undefined;

export function configureClipsForTest(opts: ClipBufferOptions | undefined) {
  testOptions = opts;
}

function revoke(p: ClipPreview | null) {
  if (p) URL.revokeObjectURL(p.url);
}

export const useClips = create<ClipsState>((set, get) => ({
  enabled: false,
  capturing: false,
  preview: null,
  uploading: null,
  error: null,

  enable: (screenTrack) => {
    if (buffer || screenTrack?.kind !== "video" || screenTrack.readyState === "ended") return;
    // INVARIANT: record a clone. The buffer stops it on cleanup; the live share keeps running.
    const own = screenTrack.clone();
    void own.applyConstraints({ frameRate: { max: CLIP_FPS } }).catch(() => {});
    try {
      buffer = new ClipBuffer(
        own,
        testOptions ?? clipBufferOptions(useAudioSettings.getState().clipSeconds),
      );
    } catch (e) {
      own.stop();
      set({ error: e instanceof Error ? e.message : String(e) });
      return;
    }
    set({ enabled: true, error: null });
  },

  disable: () => {
    generation++;
    buffer?.dispose();
    buffer = null;
    set({ enabled: false, capturing: false });
  },

  capture: async () => {
    const b = buffer;
    if (!b || get().capturing) return;
    const gen = generation;
    set({ capturing: true, error: null });
    let clip: Clip | null;
    try {
      clip = await b.capture();
    } catch {
      clip = null;
    }
    if (gen !== generation || buffer !== b) return;
    if (!clip) {
      set({ capturing: false, error: "Nothing recorded yet. Try again in a moment." });
      return;
    }
    revoke(get().preview);
    set({
      capturing: false,
      preview: { ...clip, url: URL.createObjectURL(clip.blob), takenAt: new Date() },
    });
  },

  discard: () => {
    revoke(get().preview);
    set({ preview: null, uploading: null, error: null });
  },

  share: async (conversationId, send) => {
    const p = get().preview;
    if (!p || get().uploading !== null) return false;
    const gen = generation;
    set({ uploading: "Preparing clip…", error: null });
    try {
      const file = new File([p.blob], clipFileName(p.mimeType, p.takenAt), { type: p.blob.type });
      const id = await uploadFile(conversationId, file, (f) => {
        if (get().preview === p) set({ uploading: `Uploading ${Math.round(f * 100)}%` });
      });
      if (gen !== generation || get().preview !== p) return false;
      await send(id);
    } catch (e) {
      if (get().preview === p)
        set({ uploading: null, error: e instanceof Error ? e.message : String(e) });
      return false;
    }
    if (get().preview === p) {
      revoke(p);
      set({ preview: null, uploading: null });
    }
    return true;
  },

  reset: () => {
    generation++;
    buffer?.dispose();
    buffer = null;
    revoke(get().preview);
    set({ enabled: false, capturing: false, preview: null, uploading: null, error: null });
  },
}));
