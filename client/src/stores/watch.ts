import { create as createProto } from "@bufbuild/protobuf";
import { create } from "zustand";

import type { WsClient } from "../api/ws";
import { type Anchor, anchorFrom, isStale } from "../call/watchSync";
import { CallWatchSchema, WatchAction } from "../gen/v1/calls_pb";
import { myId, useCalls } from "./calls";

const VOLUME_KEY = "riftnet.watch.volume";
const DEFAULT_VOLUME = 60;

export interface WatchNotice {
  key: bigint;
  actorId: bigint;
  action: WatchAction;
  positionMs: number;
}

interface WatchUi {
  anchor: Anchor | null;
  notice: WatchNotice | null;
  startedBy: bigint | null;
  volume: number;
  muted: boolean;
  pipHidden: boolean;
  slot: HTMLElement | null;
  error: string | null;
  setSlot: (el: HTMLElement | null) => void;
  setVolume: (volume: number) => void;
  toggleMute: () => void;
  setPipHidden: (hidden: boolean) => void;
  clearError: () => void;
}

function readVolume(): number {
  try {
    const v = Number(localStorage.getItem(VOLUME_KEY));
    return Number.isFinite(v) && v > 0 && v <= 100 ? v : DEFAULT_VOLUME;
  } catch {
    return DEFAULT_VOLUME;
  }
}

export const useWatch = create<WatchUi>()((set, get) => ({
  anchor: null,
  notice: null,
  startedBy: null,
  volume: readVolume(),
  muted: false,
  pipHidden: false,
  slot: null,
  error: null,
  setSlot: (slot) => {
    if (slot !== null || get().slot !== null) set({ slot });
  },
  setVolume: (volume) => {
    set({ volume, muted: volume === 0 });
    try {
      localStorage.setItem(VOLUME_KEY, String(volume));
    } catch {
      /* WARN: storage can be blocked; the volume just won't persist */
    }
  },
  toggleMute: () => {
    const { muted, volume } = get();
    if (volume === 0) get().setVolume(DEFAULT_VOLUME);
    else set({ muted: !muted });
  },
  setPipHidden: (pipHidden) => set({ pipHidden }),
  clearError: () => set({ error: null }),
}));

useCalls.subscribe((s, prev) => {
  const w = s.current?.watch;
  if (w === prev.current?.watch) return;
  if (!w) {
    if (useWatch.getState().anchor)
      useWatch.setState({
        anchor: null,
        notice: null,
        error: null,
        startedBy: null,
        pipHidden: false,
      });
    return;
  }
  const seen = useWatch.getState().anchor;
  if (isStale(w.id, seen?.id)) return;
  const anchor = anchorFrom(w, performance.now());
  const fresh = seen?.id !== w.id;
  const patch: Partial<WatchUi> = { anchor, startedBy: w.startedBy };
  if (fresh && w.lastAction === WatchAction.LOAD) patch.pipHidden = false;
  if (fresh && w.actorId !== myId() && (seen || w.lastAction === WatchAction.LOAD)) {
    patch.notice = {
      key: w.id,
      actorId: w.actorId,
      action: w.lastAction,
      positionMs: Number(w.positionMs),
    };
  }
  useWatch.setState(patch);
});

export async function sendWatch(
  ws: WsClient,
  action: WatchAction,
  opts: { videoId?: string; positionMs?: number } = {},
): Promise<boolean> {
  const call = useCalls.getState().current;
  if (!call) return false;
  try {
    await ws.request({
      case: "callWatch",
      value: createProto(CallWatchSchema, {
        callId: call.id,
        action,
        videoId: opts.videoId ?? "",
        positionMs: BigInt(Math.max(0, Math.round(opts.positionMs ?? 0))),
      }),
    });
    return true;
  } catch (e) {
    useWatch.setState({ error: e instanceof Error ? e.message : String(e) });
    return false;
  }
}

export { WatchAction };
