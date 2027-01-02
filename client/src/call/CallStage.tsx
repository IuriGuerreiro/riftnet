import {
  Maximize2,
  MessageSquare,
  Minimize2,
  MonitorUp,
  Pointer,
  PointerOff,
  Radio,
  Signal,
  Square,
  Users,
  X,
} from "lucide-react";
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";

import type { WsClient } from "@/api/ws";
import { Button } from "@/components/ui/button";
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from "@/components/ui/context-menu";
import { useNameFor } from "@/features/session/useRealtime";
import { useOpenPlace } from "@/features/shell/useOpen";
import { cn } from "@/lib/utils";
import { localScreenTrack, myId, useCalls } from "@/stores/calls";
import { useConnection } from "@/stores/connection";
import { useUi } from "@/stores/ui";

import { CallControls } from "./CallControls";
import { ClipControls, ClipStatus } from "./ClipControls";
import { ConnectionButton } from "./ConnectionPanel";
import { FloatingPreview } from "./FloatingPreview";
import { LaserDots } from "./LaserLayer";
import { slowCopy } from "./nativeCapture";
import { ParticipantTile } from "./ParticipantTile";
import { PeerButton } from "./PeerToPeer";
import { ControlButton as ShareControl } from "./SharePlay";
import { StreamQualityButton, StreamQualityItems } from "./StreamQualityMenu";
import { showStream } from "./streamWatch";
import { useCallInfo } from "./useCallInfo";
import { isWeak, latency, useCallStats } from "./useCallStats";
import { controlView, useControlInput } from "./useControlInput";
import { useLaserPointer } from "./useLaserPointer";
import { useStreamZoom } from "./useStreamZoom";
import { WatchSlot } from "./WatchTogether";
import { ZoomControls } from "./ZoomControls";

const PREVIEW_FPS = 15;

function useHostId() {
  const current = useCalls((s) => s.current);
  const view = controlView(current, myId());
  return view.role === "viewer" && view.granted
    ? view.other
    : current?.sharingUserIds.find((id) => id !== myId());
}

function laserAllowed(
  current: { laserUserIds: readonly bigint[] } | null | undefined,
  hostId: bigint | undefined,
  stream: MediaStream | null,
) {
  return (
    stream !== null && hostId !== undefined && (current?.laserUserIds.includes(hostId) ?? false)
  );
}

function RemoteVideo({
  ws,
  className,
  style,
  overlay,
}: {
  ws: WsClient | null;
  className?: string;
  style?: CSSProperties;
  overlay?: (hostId: bigint | undefined) => ReactNode;
}) {
  const stream = useCalls((s) => s.remoteScreen);
  const current = useCalls((s) => s.current);
  const nameFor = useNameFor();
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream;
  }, [stream]);
  useEffect(() => {
    if (stream) return showStream(ref.current);
  }, [stream]);
  const view = controlView(current, myId());
  const controlling = view.role === "viewer" && view.granted && stream !== null;
  useControlInput(ref, controlling);
  const hostId = useHostId();
  const laser = laserAllowed(current, hostId, stream);
  useLaserPointer(ref, hostId, laser && !controlling);
  return (
    <>
      <video
        ref={ref}
        autoPlay
        playsInline
        muted
        tabIndex={controlling ? 0 : -1}
        style={style}
        className={cn(
          "outline-none",
          controlling && "cursor-none ring-2 ring-warning ring-inset",
          laser && !controlling && "cursor-crosshair",
          className,
        )}
      />
      <LaserDots video={ref} hostId={hostId} nameFor={nameFor} me={myId()} />
      {hostId !== undefined && (
        <div className="absolute bottom-2 right-2 rounded-lg bg-black/70 p-1">
          <ShareControl ws={ws} hostId={hostId} nameFor={nameFor} />
        </div>
      )}
      {overlay?.(hostId)}
    </>
  );
}

function ScreenTile({ ws }: { ws: WsClient | null }) {
  const nameFor = useNameFor();
  const box = useRef<HTMLDivElement>(null);
  const stream = useCalls((s) => s.remoteScreen);
  // INVARIANT: zoom is off while controlling so remote pointer mapping stays 1:1.
  const controlling = useCalls((s) => {
    const v = controlView(s.current, myId());
    return v.role === "viewer" && v.granted;
  });
  const current = useCalls((s) => s.current);
  const hostId = useHostId();
  const laser = !controlling && laserAllowed(current, hostId, stream);
  const zoom = useStreamZoom(box, !controlling, stream, laser);
  return (
    <div
      ref={box}
      className={cn(
        "group/screen relative h-full w-full overflow-hidden rounded-2xl bg-black ring-1 ring-white/10",
        zoom.boxClass,
      )}
    >
      <RemoteVideo
        ws={ws}
        className="size-full object-contain"
        style={zoom.videoStyle}
        overlay={(hostId) => (
          <>
            <span className="pointer-events-none absolute top-2 left-2 flex items-center gap-1 rounded bg-danger-fill px-1.5 py-0.5 text-[10px] font-bold text-white">
              <Radio className="size-3" /> LIVE
            </span>
            <span className="pointer-events-none absolute bottom-2 left-2 flex items-center gap-1.5 rounded-lg bg-black/70 px-2 py-1 text-xs font-medium text-white">
              <MonitorUp className="size-3.5" />
              {hostId === undefined ? "Shared screen" : `${nameFor(hostId)}'s screen`}
            </span>
            {!controlling && (
              <ZoomControls
                scale={zoom.view.s}
                onZoomIn={zoom.zoomIn}
                onZoomOut={zoom.zoomOut}
                onReset={zoom.reset}
                panHint={laser ? "Middle-drag or two-finger drag to pan" : "Drag to pan"}
                className="absolute top-2 right-12"
              />
            )}
            <button
              type="button"
              aria-label="Fullscreen"
              onClick={() => {
                if (document.fullscreenElement) void document.exitFullscreen();
                else void box.current?.requestFullscreen();
              }}
              className="absolute top-2 right-2 grid size-8 place-items-center rounded-lg bg-black/70 text-white opacity-0 transition-opacity group-hover/screen:opacity-100 hover:bg-black/80 focus-visible:opacity-100"
            >
              <Maximize2 className="size-4" />
            </button>
          </>
        )}
      />
    </div>
  );
}

function MyShareTile({ ws, onStop }: { ws: WsClient | null; onStop: () => void }) {
  const sharing = useCalls((s) => s.sharing);
  const current = useCalls((s) => s.current);
  const captureChanges = useCalls((s) => s.captureChanges);
  const toggleLaser = useCalls((s) => s.toggleLaser);
  const nameFor = useNameFor();
  const ref = useRef<HTMLVideoElement>(null);
  const me = myId();
  const laser = me !== undefined && (current?.laserUserIds.includes(me) ?? false);
  useEffect(() => {
    const video = ref.current;
    const screen = sharing ? localScreenTrack() : null;
    if (!video || !screen) return;
    const track = slowCopy(screen, PREVIEW_FPS);
    video.srcObject = new MediaStream([track]);
    return () => {
      video.srcObject = null;
      track.stop();
    };
  }, [sharing, captureChanges]);
  useLaserPointer(ref, me, sharing && laser);
  return (
    <div className="@container relative h-full w-full overflow-hidden rounded-2xl bg-black ring-1 ring-white/10">
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <video
            ref={ref}
            autoPlay
            playsInline
            muted
            aria-label="Your shared screen"
            className={cn("absolute inset-0 size-full object-contain", laser && "cursor-crosshair")}
          />
        </ContextMenuTrigger>
        <ContextMenuContent className="w-52">
          <StreamQualityItems kind="context" />
        </ContextMenuContent>
      </ContextMenu>
      <LaserDots video={ref} hostId={me} nameFor={nameFor} me={me} />
      <span className="pointer-events-none absolute top-2 left-2 flex items-center gap-1 rounded bg-danger-fill px-1.5 py-0.5 text-[10px] font-bold text-white">
        <Radio className="size-3" /> LIVE
      </span>
      <div className="absolute bottom-2 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-xl bg-black/70 p-1.5 text-white">
        <span className="hidden items-center gap-1.5 px-1.5 text-xs font-medium whitespace-nowrap [@container(width>610px)]:flex">
          <MonitorUp className="size-3.5 text-brand-text" /> You're sharing your screen
        </span>
        <button
          type="button"
          aria-pressed={laser}
          disabled={!ws || !sharing}
          title={laser ? "Viewers can point at your screen" : "Pointers are off"}
          onClick={() => ws && void toggleLaser(ws)}
          className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg bg-white/10 px-3 text-xs font-semibold hover:bg-white/20 disabled:opacity-40"
        >
          {laser ? <Pointer className="size-3.5" /> : <PointerOff className="size-3.5" />}
          <span className="[@container(width<300px)]:sr-only">
            {laser ? "Pointers on" : "Pointers off"}
          </span>
        </button>
        <StreamQualityButton />
        <button
          type="button"
          onClick={onStop}
          className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg bg-danger-fill px-3 text-xs font-semibold hover:bg-danger-fill/85"
        >
          <Square className="size-3 fill-current" />{" "}
          <span className="[@container(width<300px)]:sr-only">Stop sharing</span>
        </button>
      </div>
    </div>
  );
}

export function CallStage({ onVoiceSettings }: { onVoiceSettings: () => void }) {
  const info = useCallInfo();
  const ws = useConnection((s) => s.ws);
  const { sharing, muted, deafened, remoteScreen, toggleShare, error, audioError } = useCalls();
  const { callView, setCallView } = useUi();
  const split = callView === "split";
  const [hidePeople, setHidePeople] = useState(false);
  const stats = useCallStats(info?.joined ?? false);
  const nameFor = useNameFor();
  if (!info) return null;
  const { call, ringing, joined, disconnected } = info;
  const me = myId();
  const hasScreen = remoteScreen !== null || sharing || info.watching;
  const weak = isWeak(stats);
  const friend = call.participantIds.find((id) => id !== me);
  const chatLabel = split ? "Hide chat" : "Show chat";
  const peopleLabel = hidePeople ? "Show participants" : "Hide participants";
  const count = call.participantIds.length;
  const people = call.participantIds.map((id) => (
    <ParticipantTile
      key={id.toString()}
      id={id}
      small={hasScreen}
      ringing={ringing && id !== me}
      muted={id === me && (muted || deafened)}
      speaking={info.isSpeaking(id)}
      onVoiceSettings={onVoiceSettings}
    />
  ));
  return (
    <section
      aria-label="Call"
      className={cn(
        "relative flex min-h-0 min-w-0 flex-1 flex-col bg-ink",
        split && "max-[1120px]:flex-[0_0_44%]",
      )}
    >
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-white/[0.06] px-3 max-sm:gap-1 max-sm:px-1">
        <Signal
          className={cn(
            "size-4 shrink-0",
            disconnected
              ? "text-destructive"
              : !joined || ringing
                ? "text-brand-text"
                : weak
                  ? "text-warning"
                  : "text-success",
          )}
        />
        <h2 className="truncate font-display text-sm font-medium">{info.title}</h2>
        <span
          role="status"
          className={cn(
            "shrink-0 text-xs tabular-nums text-muted-foreground",
            weak && "text-warning",
          )}
        >
          {ringing
            ? "Calling…"
            : !joined
              ? disconnected
                ? "Disconnected"
                : "Connecting…"
              : latency(stats)}
        </span>
        <div className="ml-auto flex items-center gap-1">
          {!info.group && <PeerButton ws={ws} nameFor={(id) => nameFor(id)} />}
          {joined && (
            <ConnectionButton
              friend={
                !info.group && count === 2 && friend !== undefined ? nameFor(friend) : undefined
              }
            />
          )}
          {sharing && <ClipControls conversationId={call.conversationId} />}
          {hasScreen && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={peopleLabel}
              title={peopleLabel}
              aria-pressed={!hidePeople}
              onClick={() => setHidePeople(!hidePeople)}
            >
              <Users />
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            className={cn("text-xs", split && "bg-brand/15 text-brand-text min-[1120px]:hidden")}
            aria-label={chatLabel}
            title={chatLabel}
            aria-pressed={split}
            onClick={() => setCallView(split ? "full" : "split")}
          >
            <MessageSquare />
            <span className="max-sm:hidden">Chat</span>
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Minimize call"
            title="Minimize call"
            onClick={() => setCallView("minimized")}
          >
            <Minimize2 />
          </Button>
        </div>
      </header>
      {(error ?? audioError) && (
        <p role="status" className="px-3 pt-1 text-xs text-warning">
          {error ?? audioError}
        </p>
      )}
      {sharing && <ClipStatus />}
      <div className="relative min-h-0 flex-1 px-3 pt-3 [container-type:size]">
        {hasScreen ? (
          <div className="flex h-full flex-col gap-2 [@container(height<280px)]:flex-row">
            <div className="min-h-0 min-w-0 flex-1">
              {info.watching ? (
                <WatchSlot />
              ) : remoteScreen ? (
                <ScreenTile ws={ws} />
              ) : (
                <MyShareTile ws={ws} onStop={() => ws && void toggleShare(ws)} />
              )}
            </div>
            {!hidePeople && (
              <div className="shrink-0 overflow-auto">
                <div className="mx-auto flex w-max gap-2 [@container(height<280px)]:flex-col [@container(height<280px)]:[&>*]:h-[clamp(52px,calc(50cqh-4px),80px)] [@container(height<280px)]:[&>*]:w-24">
                  {people}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div
            className={cn(
              "mx-auto grid h-full max-w-6xl auto-rows-fr content-center gap-2",
              count <= 1 && "grid-cols-1",
              (count === 2 || count === 4) && "grid-cols-2",
              count === 3 && "grid-cols-4 [&>*]:col-span-2 [&>*:last-child]:col-start-2",
              count >= 5 && "grid-cols-6 [&>*]:col-span-2 [&>*:nth-child(4)]:col-start-2",
              count === 2 && "[@container(aspect-ratio<13/10)]:grid-cols-1",
              count >= 3 &&
                "[@container(height<230px)]:flex [@container(height<230px)]:overflow-x-auto [@container(height<230px)]:[&>*]:min-w-32 [@container(height<230px)]:[&>*]:flex-1",
            )}
          >
            {people}
          </div>
        )}
      </div>
      <CallControls onVoiceSettings={onVoiceSettings} />
    </section>
  );
}

export function StreamPip() {
  const ws = useConnection((s) => s.ws);
  const stream = useCalls((s) => s.remoteScreen);
  const current = useCalls((s) => s.current);
  const go = useOpenPlace();
  const [hiddenFor, setHiddenFor] = useState<MediaStream | null>(null);
  if (!stream || hiddenFor === stream) return null;

  return (
    <FloatingPreview>
      <div className="relative">
        <RemoteVideo
          ws={ws}
          className="aspect-video w-full object-contain"
          overlay={() => (
            <span className="pointer-events-none absolute top-2 left-2 flex items-center gap-1 rounded bg-danger-fill px-1.5 py-0.5 text-[10px] font-bold text-white">
              <Radio className="size-3" /> LIVE
            </span>
          )}
        />
        <div className="absolute top-2 right-2 flex gap-1 opacity-80 transition-opacity group-hover/pip:opacity-100 focus-within:opacity-100">
          <button
            type="button"
            aria-label="Open call"
            onClick={() => current && go.call(current.conversationId)}
            className="grid size-7 place-items-center rounded-md bg-black/70 text-white hover:bg-black/80"
          >
            <Maximize2 className="size-3.5" />
          </button>
          <button
            type="button"
            aria-label="Hide preview"
            onClick={() => setHiddenFor(stream)}
            className="grid size-7 place-items-center rounded-md bg-black/70 text-white hover:bg-black/80"
          >
            <X className="size-3.5" />
          </button>
        </div>
      </div>
    </FloatingPreview>
  );
}
