import { Clapperboard, Maximize2, Volume1, Volume2, VolumeX, X } from "lucide-react";
import {
  type RefObject,
  type SyntheticEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useNameFor } from "@/features/session/useRealtime";
import { useOpenPlace } from "@/features/shell/useOpen";
import { cn } from "@/lib/utils";
import { useCalls } from "@/stores/calls";
import { useConnection } from "@/stores/connection";
import { sendWatch, useWatch, WatchAction, type WatchNotice } from "@/stores/watch";

import { BridgePlayer } from "./watchBridge";
import { isTwitch, kickChannel, parseWatchLink } from "./watchSource";
import {
  type Anchor,
  APPLY_SEEK_MS,
  DRIFT_MS,
  isUserSeek,
  needsResync,
  RESYNC_COOLDOWN_MS,
  targetMs,
} from "./watchSync";
import { formatTime, playerErrorText, type YTPlayer, YTState } from "./youtube";

const TICK_MS = 500;
const ECHO_WAIT_MS = 2500;
const QUIET_AFTER_SEEK_MS = 1500;
const BLOCKED_AFTER_MS = 3000;
const NOTICE_MS = 4000;
const PAUSE_DEBOUNCE_MS = 400;

class Syncer {
  private baselineMs = 0;
  private baselineAt = 0;
  private appliedId: bigint | null = null;
  private appliedAt = 0;
  private hasPlayed = false;
  private playerPlaying = false;
  private pendingUntil = 0;
  private quietUntil = 0;
  private lastResync = 0;
  private pauseTimer = 0;

  constructor(
    private readonly player: YTPlayer,
    private videoId: string,
    private readonly send: (action: WatchAction, positionMs: number) => void,
    private readonly onBlocked: (blocked: boolean) => void,
  ) {}

  apply(a: Anchor) {
    const now = performance.now();
    const target = targetMs(a, now);
    if (a.videoId === this.videoId && a.id === this.appliedId) return;
    window.clearTimeout(this.pauseTimer);
    if (!a.playing || a.videoId !== this.videoId) this.onBlocked(false);
    if (a.videoId.startsWith("twitch:")) {
      if (a.playing) this.player.playVideo();
      else this.player.pauseVideo();
    } else if (a.videoId !== this.videoId) {
      this.videoId = a.videoId;
      this.hasPlayed = false;
      this.playerPlaying = false;
      const opts = { videoId: a.videoId, startSeconds: target / 1000 };
      if (a.playing) this.player.loadVideoById(opts);
      else this.player.cueVideoById(opts);
      this.rebase(target);
      this.quietUntil = now + QUIET_AFTER_SEEK_MS;
    } else {
      if (!a.playing && !this.hasPlayed && !isTwitch(a.videoId)) {
        this.player.cueVideoById({ videoId: a.videoId, startSeconds: target / 1000 });
        this.rebase(target);
      } else {
        if (Math.abs(this.position() - target) > APPLY_SEEK_MS) this.seek(target);
        else this.rebase();
        if (a.playing) this.player.playVideo();
        else this.player.pauseVideo();
      }
    }
    this.appliedId = a.id;
    this.appliedAt = now;
    this.pendingUntil = 0;
  }

  onState(state: number) {
    this.checkSeek();
    this.playerPlaying = state === YTState.PLAYING;
    this.rebase();
    const a = this.anchor();
    if (!a) return;
    if (state === YTState.PLAYING) {
      window.clearTimeout(this.pauseTimer);
      this.hasPlayed = true;
      this.onBlocked(false);
      if (a.playing) return;
      if (performance.now() < this.quietUntil) this.player.pauseVideo();
      else this.local(WatchAction.PLAY);
    } else if (state === YTState.PAUSED && this.hasPlayed && a.playing) {
      window.clearTimeout(this.pauseTimer);
      this.pauseTimer = window.setTimeout(() => {
        const now = this.anchor();
        if (now?.playing && this.player.getPlayerState() === YTState.PAUSED)
          this.local(WatchAction.PAUSE);
      }, PAUSE_DEBOUNCE_MS);
    }
  }

  dispose() {
    window.clearTimeout(this.pauseTimer);
  }

  tick() {
    const a = this.anchor();
    if (!a) return;
    if (this.checkSeek()) return;
    this.rebase();
    const now = performance.now();
    if (a.playing && !this.hasPlayed && now - this.appliedAt > BLOCKED_AFTER_MS)
      this.onBlocked(true);
    if (a.videoId.startsWith("twitch:")) return;
    if (now < this.pendingUntil || now - this.lastResync < RESYNC_COOLDOWN_MS) return;
    const target = targetMs(a, now);
    const cur = this.position();
    const drifting = a.playing
      ? this.playerPlaying && needsResync(cur, target, this.player.getDuration() * 1000)
      : !this.playerPlaying && this.hasPlayed && Math.abs(cur - target) > DRIFT_MS;
    if (drifting) {
      this.seek(target);
      if (!a.playing) this.player.pauseVideo();
      this.lastResync = now;
    }
  }

  private anchor() {
    const a = useWatch.getState().anchor;
    return a?.videoId === this.videoId ? a : null;
  }

  private position() {
    return this.player.getCurrentTime() * 1000;
  }

  private rebase(ms = this.position()) {
    this.baselineMs = ms;
    this.baselineAt = performance.now();
  }

  private seek(target: number) {
    this.player.seekTo(target / 1000, true);
    this.rebase(target);
    this.quietUntil = performance.now() + QUIET_AFTER_SEEK_MS;
  }

  private checkSeek(): boolean {
    const now = performance.now();
    if (this.videoId.startsWith("twitch:") || !this.hasPlayed || now < this.quietUntil)
      return false;
    const cur = this.position();
    if (!isUserSeek(this.baselineMs, this.baselineAt, this.playerPlaying, cur, now)) return false;
    this.rebase(cur);
    const a = this.anchor();
    // INVARIANT: landing where the group already is (a slow programmatic seek) is not a user seek.
    if (!a || Math.abs(cur - targetMs(a, now)) <= DRIFT_MS) return false;
    this.local(WatchAction.SEEK, cur);
    return true;
  }

  private local(action: WatchAction, positionMs = this.position()) {
    this.pendingUntil = performance.now() + ECHO_WAIT_MS;
    this.send(action, positionMs);
  }
}

function sendFromPlayer(action: WatchAction, positionMs: number) {
  const ws = useConnection.getState().ws;
  if (ws) void sendWatch(ws, action, { positionMs });
}

function applyVolume(player: YTPlayer) {
  const { volume, muted } = useWatch.getState();
  player.setVolume(volume);
  if (muted) player.mute();
  else player.unMute();
}

export function WatchPlayer({ stage }: { stage: boolean }) {
  const id = useWatch((s) => s.anchor?.videoId);
  const callId = useCalls((s) => s.current?.id);
  if (!id || callId === undefined) return null;
  return (
    <PlayerShell
      key={callId.toString() + "/" + (id.includes(":") ? id : "youtube")}
      stage={stage}
    />
  );
}

function PlayerShell({ stage }: { stage: boolean }) {
  const anchor = useWatch((s) => s.anchor);
  const slot = useWatch((s) => s.slot);
  const pipHidden = useWatch((s) => s.pipHidden);
  const volume = useWatch((s) => s.volume);
  const muted = useWatch((s) => s.muted);
  const boxRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<YTPlayer | null>(null);
  const syncRef = useRef<Syncer | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [failure, setFailure] = useState<{ videoId: string | null; text: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const mode = stage && slot ? "stage" : pipHidden ? "hidden" : "pip";

  useEffect(() => {
    const host = hostRef.current;
    const first = useWatch.getState().anchor;
    if (!host || !first || kickChannel(first.videoId)) return;
    const mount = document.createElement("div");
    host.append(mount);
    let cancelled = false;
    let ready = false;
    let timer = 0;
    const fail = (code: number) => {
      if (cancelled) return;
      // INVARIANT: an error before ready means no player at all, so it shows for every video.
      const videoId = ready ? (useWatch.getState().anchor?.videoId ?? first.videoId) : null;
      setFailure({
        videoId,
        text: isTwitch(first.videoId) ? "Couldn’t load the Twitch player." : playerErrorText(code),
      });
    };
    const player: BridgePlayer = new BridgePlayer(mount, first.videoId, {
      onReady: () => {
        if (cancelled) return;
        ready = true;
        setFailure(null);
        playerRef.current = player;
        const syncer = new Syncer(player, first.videoId, sendFromPlayer, setBlocked);
        syncRef.current = syncer;
        applyVolume(player);
        const a = useWatch.getState().anchor;
        if (a) syncer.apply(a);
        timer = window.setInterval(() => syncer.tick(), TICK_MS);
      },
      onStateChange: (state) => {
        if (state === YTState.PLAYING) setFailure(null);
        syncRef.current?.onState(state);
      },
      onError: fail,
    });
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      syncRef.current?.dispose();
      syncRef.current = null;
      playerRef.current = null;
      player.destroy();
      host.replaceChildren();
    };
  }, [attempt]);

  useEffect(() => {
    if (anchor) syncRef.current?.apply(anchor);
  }, [anchor]);

  useEffect(() => {
    if (playerRef.current) applyVolume(playerRef.current);
  }, [volume, muted]);

  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box || mode !== "stage" || !slot) return;
    let raf = 0;
    let last = "";
    const place = () => {
      const r = slot.getBoundingClientRect();
      const key = `${r.left}|${r.top}|${r.width}|${r.height}`;
      if (key !== last) {
        last = key;
        Object.assign(box.style, {
          left: `${r.left}px`,
          top: `${r.top}px`,
          width: `${r.width}px`,
          height: `${r.height}px`,
        });
      }
      raf = requestAnimationFrame(place);
    };
    place();
    return () => {
      cancelAnimationFrame(raf);
      box.style.cssText = "";
    };
  }, [mode, slot]);

  const kick = kickChannel(anchor?.videoId ?? "");
  const fatal = failure?.videoId === null;
  const shownFailure =
    failure && (fatal || failure.videoId === anchor?.videoId) ? failure.text : null;

  return (
    <div
      ref={boxRef}
      aria-hidden={mode === "hidden"}
      inert={mode === "hidden"}
      aria-label="Watch together"
      role="region"
      className={cn(
        "group/watch fixed z-40 flex flex-col overflow-hidden bg-black",
        mode === "stage" && "rounded-2xl ring-1 ring-white/10",
        mode === "pip" &&
          "animate-in fade-in slide-in-from-bottom-3 right-4 bottom-4 w-80 max-w-[calc(100vw-2rem)] rounded-xl shadow-2xl ring-1 shadow-black/60 ring-white/10 duration-200",
        mode === "hidden" && "pointer-events-none top-0 -left-[10000px] h-[270px] w-[480px]",
      )}
    >
      <div className={cn("relative", mode === "pip" ? "aspect-video w-full" : "min-h-0 flex-1")}>
        {kick ? (
          <iframe
            className="absolute inset-0 size-full"
            title="Kick player"
            src={`https://player.kick.com/${kick}?autoplay=true&muted=true`}
            allow="autoplay; fullscreen"
            allowFullScreen
          />
        ) : (
          <div ref={hostRef} className="absolute inset-0 [&>iframe]:size-full" />
        )}
        <NoticePill />
        {blocked && !shownFailure && (
          <span className="pointer-events-none absolute bottom-14 left-1/2 -translate-x-1/2 rounded-xl bg-brand-fill px-4 py-2 text-sm font-semibold whitespace-nowrap text-white shadow-lg">
            Press play to join
          </span>
        )}
        {shownFailure && (
          <div className="absolute inset-0 grid place-items-center bg-black/85 p-4 text-center text-sm text-white">
            <div>
              <p>{shownFailure}</p>
              <div className="mt-3 flex justify-center gap-2">
                {fatal && (
                  <Button
                    size="sm"
                    variant="secondary"
                    className="h-7 px-2 text-xs"
                    onClick={() => {
                      setFailure(null);
                      setAttempt((n) => n + 1);
                    }}
                  >
                    Retry
                  </Button>
                )}
                {mode === "stage" && <StopButton />}
              </div>
            </div>
          </div>
        )}
      </div>
      {mode === "pip" ? <PipBar /> : <StageBar box={boxRef} />}
    </div>
  );
}

function noticeText(n: WatchNotice): string {
  switch (n.action) {
    case WatchAction.LOAD:
      return "started a video";
    case WatchAction.PLAY:
      return "pressed play";
    case WatchAction.PAUSE:
      return "paused";
    case WatchAction.SEEK:
      return `skipped to ${formatTime(n.positionMs)}`;
    default:
      return "changed playback";
  }
}

function NoticePill() {
  const notice = useWatch((s) => s.notice);
  const nameFor = useNameFor();
  const [goneKey, setGoneKey] = useState<bigint | null>(null);
  useEffect(() => {
    if (!notice) return;
    const key = notice.key;
    const t = window.setTimeout(() => setGoneKey(key), NOTICE_MS);
    return () => window.clearTimeout(t);
  }, [notice]);
  if (!notice || goneKey === notice.key) return null;
  return (
    <span
      role="status"
      className="animate-in fade-in pointer-events-none absolute top-3 left-1/2 max-w-[90%] -translate-x-1/2 truncate rounded-full bg-black/75 px-3 py-1 text-xs font-medium text-white backdrop-blur"
    >
      <b>{nameFor(notice.actorId)}</b> {noticeText(notice)}
    </span>
  );
}

const barButton =
  "grid size-7 shrink-0 place-items-center rounded-md text-white/80 hover:bg-white/10 hover:text-white";

function StageBar({ box }: { box: RefObject<HTMLDivElement | null> }) {
  const nameFor = useNameFor();
  const kick = useWatch((s) => kickChannel(s.anchor?.videoId ?? ""));
  const startedBy = useWatch((s) => s.startedBy);
  const volume = useWatch((s) => s.volume);
  const muted = useWatch((s) => s.muted);
  const error = useWatch((s) => s.error);
  const setVolume = useWatch((s) => s.setVolume);
  const toggleMute = useWatch((s) => s.toggleMute);
  const clearError = useWatch((s) => s.clearError);
  useEffect(() => {
    if (!error) return;
    const t = window.setTimeout(clearError, 5000);
    return () => window.clearTimeout(t);
  }, [error, clearError]);
  const silent = muted || volume === 0;
  const VolumeIcon = silent ? VolumeX : volume < 50 ? Volume1 : Volume2;
  return (
    <div className="flex h-10 shrink-0 items-center gap-2 border-t border-white/10 bg-surface-1 px-3 text-xs">
      <Clapperboard className="size-4 shrink-0 text-brand-text" />
      {error ? (
        <span role="alert" className="min-w-0 flex-1 truncate text-destructive">
          {error}
        </span>
      ) : (
        <span className="min-w-0 flex-1 truncate font-medium">
          {kick ? "Kick · Local controls" : "Watching together"}
          {startedBy !== null && (
            <span className="text-muted-foreground"> · started by {nameFor(startedBy)}</span>
          )}
        </span>
      )}
      {!kick && (
        <>
          {" "}
          <button
            type="button"
            aria-label={silent ? "Unmute video" : "Mute video"}
            title="Only changes the volume for you"
            onClick={toggleMute}
            className={barButton}
          >
            <VolumeIcon className="size-4" />
          </button>
          <input
            type="range"
            min={0}
            max={100}
            value={muted ? 0 : volume}
            aria-label="Video volume (only for you)"
            onChange={(e) => setVolume(Number(e.target.value))}
            className="w-24 accent-(--brand-fill)"
          />
        </>
      )}
      <button
        type="button"
        aria-label="Fullscreen"
        onClick={() => {
          if (document.fullscreenElement) void document.exitFullscreen();
          else void box.current?.requestFullscreen();
        }}
        className={barButton}
      >
        <Maximize2 className="size-4" />
      </button>
      <StopButton />
    </div>
  );
}

function StopButton({ className }: { className?: string }) {
  const ws = useConnection((s) => s.ws);
  return (
    <Button
      size="sm"
      variant="destructive"
      className={cn("h-7 px-2 text-xs", className)}
      disabled={!ws}
      onClick={() => ws && void sendWatch(ws, WatchAction.STOP)}
    >
      Stop for everyone
    </Button>
  );
}

function PipBar() {
  const conversationId = useCalls((s) => s.current?.conversationId);
  const go = useOpenPlace();
  const setPipHidden = useWatch((s) => s.setPipHidden);
  const openStage = () => {
    if (conversationId !== undefined) go.call(conversationId);
  };
  return (
    <div className="flex items-center gap-1 bg-surface-1 px-3 py-1.5">
      <Clapperboard className="size-3.5 shrink-0 text-brand-text" />
      <span className="min-w-0 flex-1 truncate text-xs font-semibold">Watching together</span>
      <button type="button" aria-label="Open call" onClick={openStage} className={barButton}>
        <Maximize2 className="size-3.5" />
      </button>
      <button
        type="button"
        aria-label="Hide video (keeps playing)"
        onClick={() => setPipHidden(true)}
        className={barButton}
      >
        <X className="size-3.5" />
      </button>
    </div>
  );
}

export function WatchSlot() {
  const setSlot = useWatch((s) => s.setSlot);
  return (
    <div
      ref={(el) => {
        setSlot(el);
        return () => setSlot(null);
      }}
      className="h-full w-full rounded-2xl bg-black"
    />
  );
}

export function WatchButton({ disabled }: { disabled: boolean }) {
  const ws = useConnection((s) => s.ws);
  const watching = useCalls((s) => s.current?.watch !== undefined);
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const label = watching ? "Change or stop video" : "Watch together";

  const submit = async (e: SyntheticEvent) => {
    e.preventDefault();
    if (!ws) return;
    const link = parseWatchLink(url);
    if (!link) {
      setError("Paste a YouTube, Twitch, or Kick link.");
      return;
    }
    setBusy(true);
    const ok = await sendWatch(ws, WatchAction.LOAD, {
      videoId: link.videoId,
      positionMs: link.startMs,
    });
    setBusy(false);
    if (ok) {
      setOpen(false);
      setUrl("");
      setError(null);
    } else {
      setError(useWatch.getState().error ?? "Couldn't start the video.");
      useWatch.getState().clearError();
    }
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setError(null);
      }}
    >
      <PopoverTrigger asChild>
        <Button
          size="icon-lg"
          variant="secondary"
          aria-label={label}
          title={label}
          aria-pressed={watching}
          disabled={disabled}
          className={cn(
            "rounded-xl max-sm:size-8",
            watching && "bg-brand-fill hover:bg-brand-hover",
          )}
        >
          <Clapperboard className="size-[18px]" />
        </Button>
      </PopoverTrigger>
      <PopoverContent side="top" className="w-80">
        <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-2">
          <p className="text-sm font-semibold">{watching ? "Change video" : "Watch together"}</p>
          <p className="text-xs text-muted-foreground">
            Paste a YouTube, Twitch, or Kick link. Twitch live shares play and pause. Kick controls
            are local.
          </p>
          <Input
            autoFocus
            value={url}
            onChange={(e) => {
              setUrl(e.target.value);
              setError(null);
            }}
            placeholder="https://twitch.tv/channel or kick.com/channel"
            aria-invalid={error !== null}
            aria-label="Video or stream link"
          />
          {error && (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}
          <div className="mt-1 flex justify-end gap-2">
            {watching && (
              <Button
                type="button"
                size="sm"
                variant="destructive"
                onClick={() => {
                  if (ws) void sendWatch(ws, WatchAction.STOP);
                  setOpen(false);
                }}
              >
                Stop for everyone
              </Button>
            )}
            <Button type="submit" size="sm" disabled={!url.trim() || busy || !ws}>
              {watching ? "Switch" : "Start"}
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}
