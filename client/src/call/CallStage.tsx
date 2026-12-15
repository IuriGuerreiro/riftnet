import {
  HeadphoneOff,
  Headphones,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  MonitorUp,
  PhoneOff,
  Pointer,
  PointerOff,
  Radio,
  Square,
  Users,
  Volume2,
  X,
} from "lucide-react";
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";

import type { WsClient } from "@/api/ws";
import { Avatar } from "@/components/Avatar";
import { useNameFor } from "@/features/session/useRealtime";
import { toneFor } from "@/lib/tone";
import { cn } from "@/lib/utils";
import { localScreen, myId, useCalls } from "@/stores/calls";
import { useChat } from "@/stores/chat";
import { useConnection } from "@/stores/connection";
import { useUi } from "@/stores/ui";

import { ConnectionButton } from "./ConnectionPanel";
import { LaserDots } from "./LaserLayer";
import { PeerButton } from "./PeerToPeer";
import { ControlButton as ShareControl } from "./SharePlay";
import { useCallInfo } from "./useCallInfo";
import { controlView, useControlInput } from "./useControlInput";
import { useLaserPointer } from "./useLaserPointer";
import { useStreamZoom } from "./useStreamZoom";
import { ZoomControls } from "./ZoomControls";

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
        <div className="absolute bottom-2 right-2 rounded-lg bg-black/60 p-1 backdrop-blur">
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
            <span className="pointer-events-none absolute bottom-2 left-2 flex items-center gap-1.5 rounded-lg bg-black/60 px-2 py-1 text-xs font-medium text-white backdrop-blur">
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
              className="absolute top-2 right-2 grid size-8 place-items-center rounded-lg bg-black/60 text-white opacity-0 backdrop-blur transition-opacity group-hover/screen:opacity-100 hover:bg-black/80 focus-visible:opacity-100"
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
  const toggleLaser = useCalls((s) => s.toggleLaser);
  const nameFor = useNameFor();
  const ref = useRef<HTMLVideoElement>(null);
  const me = myId();
  const laser = me !== undefined && (current?.laserUserIds.includes(me) ?? false);
  useEffect(() => {
    if (ref.current) ref.current.srcObject = sharing ? localScreen() : null;
  }, [sharing]);
  useLaserPointer(ref, me, sharing && laser);
  return (
    <div className="relative h-full w-full overflow-hidden rounded-2xl bg-black ring-1 ring-white/10">
      <video
        ref={ref}
        autoPlay
        playsInline
        muted
        aria-label="Your shared screen"
        className={cn("absolute inset-0 size-full object-contain", laser && "cursor-crosshair")}
      />
      <LaserDots video={ref} hostId={me} nameFor={nameFor} me={me} />
      <span className="pointer-events-none absolute top-2 left-2 flex items-center gap-1 rounded bg-danger-fill px-1.5 py-0.5 text-[10px] font-bold text-white">
        <Radio className="size-3" /> LIVE
      </span>
      <div className="absolute bottom-2 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-xl bg-black/60 p-1.5 text-white backdrop-blur">
        <span className="flex items-center gap-1.5 px-1.5 text-xs font-medium">
          <MonitorUp className="size-3.5 text-brand-text" /> You're sharing your screen
        </span>
        <button
          type="button"
          aria-pressed={laser}
          disabled={!ws || !sharing}
          title={laser ? "Viewers can point at your screen" : "Pointers are off"}
          onClick={() => ws && void toggleLaser(ws)}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white/10 px-3 text-xs font-semibold hover:bg-white/20 disabled:opacity-40"
        >
          {laser ? <Pointer className="size-3.5" /> : <PointerOff className="size-3.5" />}
          {laser ? "Pointers on" : "Pointers off"}
        </button>
        <button
          type="button"
          onClick={onStop}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-danger-fill px-3 text-xs font-semibold hover:bg-danger-fill/85"
        >
          <Square className="size-3 fill-current" /> Stop sharing
        </button>
      </div>
    </div>
  );
}

function PersonTile({
  id,
  speaking,
  muted,
  ringing,
  small,
}: {
  id: bigint;
  speaking: boolean;
  muted: boolean;
  ringing: boolean;
  small?: boolean;
}) {
  const nameFor = useNameFor();
  const me = id === myId();
  return (
    <div
      className={cn(
        "relative aspect-video overflow-hidden rounded-2xl transition-shadow duration-150",
        small ? "w-40 shrink-0" : "w-full",
        ringing && "opacity-60",
        speaking
          ? "shadow-[0_0_24px_-4px_var(--success)] ring-2 ring-success"
          : "ring-1 ring-white/5",
      )}
      style={{
        background: `radial-gradient(circle at 50% 42%, color-mix(in srgb, ${toneFor(id.toString()).fg} 14%, var(--surface-1)), var(--rift-ink) 78%)`,
      }}
    >
      <span className="absolute inset-0 grid place-items-center">
        <span
          className={cn(
            "rounded-full transition-transform duration-200",
            speaking && "scale-105",
            ringing && "animate-pulse motion-reduce:animate-none",
            small ? "[&>*]:size-11!" : "[&>*]:size-20! [&>*]:text-2xl!",
          )}
        >
          <Avatar userId={id} size="lg" />
        </span>
      </span>
      <span className="absolute bottom-2 left-2 flex max-w-[85%] items-center gap-1.5 rounded-lg bg-black/55 px-2 py-1 text-xs font-medium text-white backdrop-blur">
        {muted && <MicOff className="size-3 text-destructive" />}
        <span className="truncate">
          {nameFor(id)}
          {me ? " (you)" : ringing ? " · ringing…" : ""}
        </span>
      </span>
    </div>
  );
}

function StageButton({
  label,
  active,
  danger,
  wide,
  disabled,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  danger?: boolean;
  wide?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "grid h-12 place-items-center rounded-2xl transition-all duration-150 active:scale-95 disabled:opacity-40",
        wide ? "w-16" : "w-12",
        danger
          ? "bg-danger-fill text-white hover:bg-danger-fill/85"
          : active
            ? "bg-white text-ink hover:bg-white/90"
            : "bg-white/10 text-white hover:bg-white/20",
      )}
    >
      {children}
    </button>
  );
}

export function CallStage() {
  const info = useCallInfo();
  const ws = useConnection((s) => s.ws);
  const {
    sharing,
    speaking,
    muted,
    deafened,
    remoteScreen,
    toggleMute,
    toggleDeafen,
    toggleShare,
    leave,
  } = useCalls();
  const setStageOpen = useUi((s) => s.setStageOpen);
  const nameFor = useNameFor();
  if (!info) return null;
  const { call, ringing, joined } = info;
  const me = myId();
  const someoneElseSharing = call.sharingUserIds.some((id) => id !== me);
  const friend = call.participantIds.find((id) => id !== me);
  const hasScreen = remoteScreen !== null || sharing;

  const person = (id: bigint, small?: boolean) => (
    <PersonTile
      key={id.toString()}
      id={id}
      small={small}
      ringing={ringing && id !== me}
      muted={id === me && (muted || deafened)}
      speaking={!ringing && speaking.includes(id) && !(id === me && (muted || deafened))}
    />
  );

  return (
    <section aria-label="Call" className="relative flex min-w-0 flex-1 flex-col bg-ink">
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-white/[0.06] px-4">
        <span className="grid size-8 place-items-center rounded-lg bg-success/15 text-success">
          <Volume2 className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[15px] leading-tight font-semibold">{info.title}</h2>
          <p className="truncate text-xs text-muted-foreground">
            {info.group ? "Group call" : "Direct call"} ·{" "}
            {ringing ? (
              <span role="status">Calling…</span>
            ) : joined ? (
              <span className="text-success">Connected</span>
            ) : (
              <span role="status">Connecting…</span>
            )}
          </p>
        </div>
        {!info.group && <PeerButton ws={ws} nameFor={(id) => nameFor(id)} />}
        {joined && (
          <ConnectionButton
            friend={!info.group && friend !== undefined ? nameFor(friend) : undefined}
          />
        )}
        <span className="flex items-center gap-1.5 rounded-lg bg-white/5 px-2.5 py-1 text-xs text-muted-foreground">
          <Users className="size-3.5" /> {call.participantIds.length}
        </span>
        <button
          type="button"
          onClick={() => setStageOpen(false)}
          className="flex h-8 items-center gap-1.5 rounded-lg bg-white/5 px-3 text-xs font-medium text-foreground hover:bg-white/10"
        >
          <MessageSquare className="size-3.5" /> Chat
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-4 pb-2">
        {hasScreen ? (
          <div className="flex h-full flex-col gap-3">
            <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden">
              {remoteScreen ? (
                <ScreenTile ws={ws} />
              ) : (
                <MyShareTile ws={ws} onStop={() => ws && void toggleShare(ws)} />
              )}
            </div>
            <div className="shrink-0 overflow-x-auto p-1">
              <div className="mx-auto flex w-max gap-3">
                {call.participantIds.map((id) => person(id, true))}
              </div>
            </div>
          </div>
        ) : (
          <div className="mx-auto grid min-h-full max-w-5xl [grid-template-columns:repeat(auto-fit,minmax(260px,1fr))] gap-3 [align-content:safe_center]">
            {call.participantIds.map((id) => person(id))}
          </div>
        )}
      </div>

      <div className="flex shrink-0 justify-center pt-2 pb-4">
        <div className="flex items-center gap-2 rounded-3xl border border-white/10 bg-surface-1/85 p-2 shadow-2xl shadow-black/50 backdrop-blur-md">
          <StageButton label={muted ? "Unmute" : "Mute"} active={muted} onClick={toggleMute}>
            {muted ? <MicOff className="size-5" /> : <Mic className="size-5" />}
          </StageButton>
          <StageButton
            label={deafened ? "Undeafen" : "Deafen"}
            active={deafened}
            onClick={toggleDeafen}
          >
            {deafened ? <HeadphoneOff className="size-5" /> : <Headphones className="size-5" />}
          </StageButton>
          <StageButton
            label={sharing ? "Stop sharing" : "Share screen"}
            active={sharing}
            disabled={!ws || !joined || (!sharing && someoneElseSharing)}
            onClick={() => ws && void toggleShare(ws)}
          >
            <MonitorUp className="size-5" />
          </StageButton>
          <span className="mx-1 h-8 w-px bg-white/10" />
          <StageButton
            label={ringing ? "Cancel call" : "Leave call"}
            danger
            wide
            disabled={!ws}
            onClick={() => {
              if (!ws) return;
              void leave(ws);
              setStageOpen(false);
            }}
          >
            <PhoneOff className="size-5" />
          </StageButton>
        </div>
      </div>
    </section>
  );
}

export function StreamPip() {
  const ws = useConnection((s) => s.ws);
  const stream = useCalls((s) => s.remoteScreen);
  const current = useCalls((s) => s.current);
  const nameFor = useNameFor();
  const setStageOpen = useUi((s) => s.setStageOpen);
  const showChat = useUi((s) => s.showChat);
  const [hiddenFor, setHiddenFor] = useState<MediaStream | null>(null);
  if (!stream || hiddenFor === stream) return null;

  const openStage = () => {
    if (ws && current) {
      void useChat.getState().select(ws, current.conversationId);
      showChat();
    }
    setStageOpen(true);
  };

  return (
    <div className="animate-in fade-in slide-in-from-bottom-3 group/pip fixed right-4 bottom-4 z-40 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl bg-black shadow-2xl ring-1 shadow-black/60 ring-white/10 duration-200">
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
            onClick={openStage}
            className="grid size-7 place-items-center rounded-md bg-black/60 text-white backdrop-blur hover:bg-black/80"
          >
            <Maximize2 className="size-3.5" />
          </button>
          <button
            type="button"
            aria-label="Hide preview"
            onClick={() => setHiddenFor(stream)}
            className="grid size-7 place-items-center rounded-md bg-black/60 text-white backdrop-blur hover:bg-black/80"
          >
            <X className="size-3.5" />
          </button>
        </div>
      </div>
      <div className="flex items-center gap-2 bg-surface-1 px-3 py-2">
        <span className="min-w-0 flex-1 truncate text-xs font-semibold">
          {(() => {
            const host = current?.sharingUserIds.find((id) => id !== myId());
            return host === undefined ? "Shared screen" : `${nameFor(host)}'s screen`;
          })()}
        </span>
      </div>
    </div>
  );
}
