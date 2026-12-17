import { create as createProto } from "@bufbuild/protobuf";
import { create } from "zustand";

import type { WsClient } from "../api/ws";
import {
  type AudioPreferences,
  isParticipantMuted,
  participantVolume,
  useAudioSettings,
} from "../call/audioPreferences";
import { CallPlayback, captureMicrophone, type Microphone } from "../call/callAudio";
import { useClips } from "../call/clips";
import { DirectLink, type DirectState } from "../call/directLink";
import { type Slot, SLOTS, stunServer } from "../call/directSdp";
import { attachLaser, detachLaser } from "../call/laser";
import { LASER } from "../call/laserWire";
import { startVoiceActivation } from "../call/micActivation";
import type { NetworkTestState } from "../call/networkTest";
import {
  decodeTagged,
  encodeInput,
  type HostState,
  hostStep,
  type InputEvent,
  LATEST,
  type MonitorInfo,
  type Rect,
  RELIABLE,
} from "../call/sharePlayWire";
import { StreamTuner } from "../call/streamTuner";
import { suppressionNotice } from "../call/suppression";
import type { Profile } from "../call/videoCodec";
import { useVoiceEq, voiceEqFor } from "../call/voiceEq";
import { leveledVolume, VoiceLeveler } from "../call/voiceLeveler";
import {
  type Call,
  CallAcceptSchema,
  CallControlAction,
  CallControlSchema,
  CallDeclineSchema,
  CallH264,
  CallJoinSchema,
  CallLeaveSchema,
  CallP2pAction,
  CallP2pSchema,
  CallP2pSignalSchema,
  CallScreenShareSchema,
  CallSdpKind,
  CallStartSchema,
  CallState,
} from "../gen/v1/calls_pb";
import type { Envelope } from "../gen/v1/envelope_pb";
import { JoinFriendCallSchema } from "../gen/v1/presence_pb";
import { platform } from "../platform";
import { invoke, listen } from "../platform/desktop";

interface CallsState {
  current: Call | null;
  incoming: Call | null;
  joined: boolean;
  muted: boolean;
  deafened: boolean;
  audioError: string | null;
  audioStatus: string | null;
  shortcutStatus: string | null;
  speaking: bigint[];
  toggleDeafen: () => void;
  sharing: boolean;
  remoteScreen: MediaStream | null;
  direct: DirectState;
  networkTest: NetworkTestState;
  error: string | null;
  hostArmedFor: bigint | null;

  attach: (ws: WsClient, myId: bigint | undefined) => void;
  call: (ws: WsClient, conversationId: bigint) => Promise<void>;
  joinFriend: (ws: WsClient, friendId: bigint) => Promise<void>;
  accept: (ws: WsClient) => Promise<void>;
  decline: (ws: WsClient) => Promise<void>;
  leave: (ws: WsClient) => Promise<void>;
  toggleMute: () => void;
  toggleShare: (ws: WsClient) => Promise<void>;
  requestControl: (ws: WsClient, hostId: bigint) => Promise<void>;
  answerControl: (
    ws: WsClient,
    requestId: bigint,
    approval: { monitor: Rect; warningAcknowledged: true } | null,
  ) => Promise<void>;
  revokeControl: (ws: WsClient) => Promise<void>;
  toggleLaser: (ws: WsClient) => Promise<void>;
}

let pc: RTCPeerConnection | null = null;
let mic: Microphone | null = null;
let micSender: RTCRtpSender | null = null;
let micChanges = Promise.resolve();
let mediaGeneration = 0;
let stopVoiceActivation: (() => void) | undefined;
let shortcutUpdates = Promise.resolve();
let shortcutKey: string | null = null;
let shortcutDown = false;
let releaseTimer = 0;
let stopShortcutEvents: (() => void) | undefined;
let screen: MediaStream | null = null;
let videoSender: RTCRtpSender | null = null;
let screenAudioSender: RTCRtpSender | null = null;
let picking = false;
let joiningFriend = false;
let screenIn: MediaStream | null = null;
let onAir: MediaStream | null = null;
const streamTuner = new StreamTuner();
const PLAYABLE: Partial<Record<CallH264, Profile[]>> = {
  [CallH264.NONE]: [],
  [CallH264.MAIN]: ["main"],
  [CallH264.HIGH]: ["high", "main"],
};
let direct: DirectLink | null = null;
let directScreen: MediaStream | null = null;
let stun: string | undefined;
let me: bigint | undefined;
let inputCh: RTCDataChannel | null = null;
let moveCh: RTCDataChannel | null = null;
let screenSize = { width: 0, height: 0 };
let shareControllable = false;
let laserOn = true;
const host: HostState = { armed: null, seen: new Set() };
let armedController: bigint | null = null;
let hostSupported: Promise<boolean> | null = null;
let unlistenHotkey: (() => void) | null = null;
let attachGen = 0;
let liveWs: WsClient | null = null;
const legacyVoice = new CallPlayback();
const voices = new Map<bigint, RemoteAudio>();
const streamAudio = new Map<bigint, RemoteAudio>();
const directVoices = new Map<bigint, RemoteAudio>();
const directStreams = new Map<bigint, RemoteAudio>();
interface RemoteAudio {
  playback: CallPlayback;
  lastSpeech: number;
  leveler: VoiceLeveler;
}
let audioPollTimer = 0;
let lastPlaybackUpdate = 0;
let modernAudio = false;

const audioSignal = "call-audio-v1";
const remoteTrackId = /^(voice|screen)-([0-9]{1,20})-[0-9]+$/;

export function peerConnection() {
  return pc;
}

export function mediaConnection() {
  return direct?.live ? direct.pc : pc;
}

export function activeAudioDevices() {
  return {
    input: mic?.input.label,
  };
}

export function localScreen() {
  return screen;
}

export function localScreenTrack(): MediaStreamTrack | null {
  return localScreen()?.getVideoTracks()[0] ?? null;
}

export function myId() {
  return me;
}

async function desktop<T>(cmd: string, args?: Record<string, unknown>): Promise<T | null> {
  if (platform.kind !== "desktop") return null;
  return (await invoke(cmd, args)) as T;
}

function canHost(): Promise<boolean> {
  hostSupported ??= desktop<boolean>("share_play_supported")
    .then((ok) => ok === true)
    .catch(() => false);
  return hostSupported;
}

export function sendInput(e: InputEvent) {
  const ch = e.t === "move" ? moveCh : inputCh;
  const control = useCalls.getState().current?.control;
  if (!control?.granted || control.controllerId !== me) return;
  if (ch?.readyState === "open") {
    ch.send(encodeInput(e, control.grantId));
  }
}

export function listMonitors(): Promise<{ monitors: MonitorInfo[]; suggested: number | null }> {
  return desktop<{ monitors: MonitorInfo[]; suggested: number | null }>("share_play_monitors", {
    ...screenSize,
  }).then((r) => r ?? { monitors: [], suggested: null });
}

function disarm() {
  host.armed = null;
  armedController = null;
  useCalls.setState({ hostArmedFor: null });
  void desktop("share_play_revoke").catch((e: unknown) => console.warn("share play", e));
}

function syncHost(call: Call | null, sharing: boolean) {
  for (;;) {
    const step = hostStep(host, call?.control, me, sharing);
    if (step.kind === "none") return;
    if (step.kind === "revoke") {
      disarm();
      continue;
    }
    host.seen.add(step.grantId);
    host.armed = step.grantId;
    armedController = step.controllerId;
    useCalls.setState({ hostArmedFor: step.controllerId });
    desktop("share_play_arm", {
      grantId: step.grantId.toString(),
      controllerId: step.controllerId.toString(),
      requestId: step.requestId.toString(),
    }).catch((e: unknown) => {
      console.warn("share play arm", e);
      if (host.armed === step.grantId) hostLost("Couldn't start remote control");
    });
    return;
  }
}

function hostLost(reason?: string) {
  if (host.armed === null && armedController === null) return;
  disarm();
  if (reason) useCalls.setState({ error: reason });
  const ws = liveWs;
  if (ws) void useCalls.getState().revokeControl(ws);
}

function onRemoteInput(data: unknown, lossy: boolean) {
  if (!(data instanceof ArrayBuffer) || armedController === null) return;
  const msg = decodeTagged(data);
  if (msg?.sender !== armedController || msg.grantId !== host.armed) return;
  let event: unknown;
  try {
    event = JSON.parse(msg.json);
  } catch {
    return;
  }
  // INVARIANT: the Rust side checks the grant again before touching the OS.
  void desktop("share_play_input", {
    sender: msg.sender.toString(),
    grantId: msg.grantId.toString(),
    lossy,
    event,
  }).catch(() => {});
}

function hangUpMedia() {
  useClips.getState().reset();
  disarm();
  inputCh = moveCh = null;
  detachLaser();
  mediaGeneration++;
  stopVoiceActivation?.();
  stopVoiceActivation = undefined;
  stopShortcutEvents?.();
  stopShortcutEvents = undefined;
  resetPushToTalk();
  closeDirect();
  streamTuner.stop();
  pc?.close();
  mic?.close();
  for (const t of screen?.getTracks() ?? []) t.stop();
  pc = mic = micSender = screen = screenIn = onAir = null;
  stun = undefined;
  videoSender = screenAudioSender = null;
  legacyVoice.close();
  for (const tracks of [voices, streamAudio]) {
    for (const source of tracks.values()) source.playback.close();
    tracks.clear();
  }
  window.clearInterval(audioPollTimer);
  modernAudio = false;
  updateShortcut();
  useCalls.setState({ deafened: false, audioError: null, audioStatus: null, speaking: [] });
}

export const useCalls = create<CallsState>((set, get) => {
  async function join(
    ws: WsClient,
    target: { kind: "call"; call: Call } | { kind: "friend"; id: bigint },
  ) {
    const generation = mediaGeneration;
    const prefs = useAudioSettings.getState();
    const captured = await captureMicrophone(prefs, true);
    if (generation !== mediaGeneration) {
      captured.close();
      return;
    }
    mic = captured;
    const connection = new RTCPeerConnection();
    pc = connection;
    syncMicrophoneMute();
    micSender = pc.addTransceiver(mic.track, { direction: "sendrecv" }).sender;
    watchMicrophone(mic, prefs);
    bindPushToTalk();
    updateShortcut();
    const latest = useAudioSettings.getState();
    if (captureChanged(prefs, latest)) refreshMicrophone();
    else if (mic.gain) mic.gain.gain.value = latest.inputVolume / 100;
    videoSender = pc.addTransceiver("video", { direction: "sendrecv" }).sender;
    inputCh = pc.createDataChannel(RELIABLE, { ordered: true });
    moveCh = pc.createDataChannel(LATEST, { ordered: false, maxRetransmits: 0 });
    for (const ch of [inputCh, moveCh]) {
      ch.binaryType = "arraybuffer";
      const lossy = ch === moveCh;
      ch.onmessage = (e: MessageEvent) => onRemoteInput(e.data, lossy);
      ch.onclose = () => hostLost("Remote control ended: connection lost");
    }
    attachLaser(connection.createDataChannel(LASER, { ordered: false, maxRetransmits: 0 }), () => ({
      call: pc === connection ? get().current : null,
      me,
    }));
    const audioChannel = connection.createDataChannel(audioSignal);
    audioChannel.onmessage = (event: MessageEvent<unknown>) => {
      if (typeof event.data !== "string" || pc !== connection) return;
      void answerAudioOffer(connection, audioChannel, event.data).catch(() => {
        if (pc === connection) set({ audioError: "Could not negotiate the call audio tracks." });
      });
    };
    audioPollTimer = window.setInterval(updatePlayback, 90);
    pc.ontrack = (e) => {
      if (pc !== connection) return;
      const track = e.track;
      if (track.kind === "audio") {
        attachRemoteAudio(track);
        return;
      }
      screenIn = new MediaStream([track]);
      showScreen(get().current);
    };
    pc.onconnectionstatechange = () => {
      if (pc !== connection) return;
      const state = connection.connectionState;
      if (state === "disconnected" || state === "failed" || state === "closed")
        hostLost("Remote control ended: connection lost");
      if (state === "connected") set({ joined: true });
      if (state === "failed") set({ error: "Audio connection failed", joined: false });
    };
    const offer = await pc.createOffer();
    offer.sdp = offer.sdp?.replace(/(a=fmtp:111 [^\r\n]*)/, "$1;usedtx=1;maxaveragebitrate=64000");
    await pc.setLocalDescription(offer);

    const reply = await ws.request(
      target.kind === "friend"
        ? {
            case: "joinFriendCall",
            value: createProto(JoinFriendCallSchema, {
              friendId: target.id,
              sdpOffer: offer.sdp ?? "",
            }),
          }
        : {
            case: "callJoin",
            value: createProto(CallJoinSchema, {
              callId: target.call.id,
              sdpOffer: offer.sdp ?? "",
            }),
          },
    );
    if (reply.case !== "callJoined") throw new Error("Could not join the call");
    if (pc !== connection) return;
    await connection.setRemoteDescription({ type: "answer", sdp: reply.value.sdpAnswer });
    stun = import.meta.env.VITE_STUN_URL ?? stunServer(reply.value.sdpAnswer);
    if (pc !== connection) return;
    set({ current: reply.value.call ?? (target.kind === "friend" ? null : target.call) });
    showScreen(get().current);
    updatePlayback();
  }

  async function announceShare(ws: WsClient, sharing: boolean, controllable = false) {
    const call = get().current;
    if (!call) return;
    await ws.request({
      case: "callScreenShare",
      value: createProto(CallScreenShareSchema, {
        callId: call.id,
        sharing,
        controllable,
        laser: sharing && laserOn,
      }),
    });
  }

  async function stopShare(ws: WsClient) {
    useClips.getState().reset();
    for (const t of screen?.getTracks() ?? []) t.stop();
    screen = onAir = null;
    set({ sharing: false });
    disarm();
    await Promise.allSettled([routeMedia(), announceShare(ws, false)]);
  }

  async function run(fn: () => Promise<void>) {
    try {
      set({ error: null });
      await fn();
    } catch (e) {
      hangUpMedia();
      set({
        current: null,
        joined: false,
        sharing: false,
        remoteScreen: null,
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }

  function onPush(p: Envelope["payload"], myId: bigint | undefined) {
    const { current, incoming } = get();
    switch (p.case) {
      case "callIncoming":
        if (p.value.call && current?.id !== p.value.call.id) set({ incoming: p.value.call });
        break;
      case "callUpdated": {
        const call = p.value.call;
        if (!call) break;
        if (current?.id === call.id) {
          set({ current: call });
          showScreen(call);
          syncHost(call, get().sharing);
        }
        if (
          incoming?.id === call.id &&
          myId !== undefined &&
          call.participantIds.includes(myId) &&
          current?.id !== call.id
        )
          set({ incoming: null });
        break;
      }
      case "callP2pSignal": {
        const { callId, requestId, attempt, kind, sdp } = p.value;
        if (current?.id === callId && direct?.requestId === requestId)
          void direct.receive(attempt, kind === CallSdpKind.OFFER ? "offer" : "answer", sdp);
        break;
      }
      case "callEnded":
        if (current?.id === p.value.callId) {
          hangUpMedia();
          set({ current: null, joined: false, muted: false, sharing: false, remoteScreen: null });
        }
        if (incoming?.id === p.value.callId) set({ incoming: null });
        break;
      default:
        break;
    }
  }

  async function sendControl(ws: WsClient, action: CallControlAction, userId = 0n, requestId = 0n) {
    const call = get().current;
    if (!call) return;
    try {
      const reply = await ws.request({
        case: "callControl",
        value: createProto(CallControlSchema, { callId: call.id, action, userId, requestId }),
      });
      if (reply.case === "callResult" && reply.value.call && get().current?.id === call.id) {
        set({ current: reply.value.call });
        syncHost(reply.value.call, get().sharing);
      }
    } catch (e) {
      if (action === CallControlAction.GRANT && host.armed === null) disarm();
      set({ error: e instanceof Error ? e.message : String(e) });
    }
  }

  return {
    current: null,
    incoming: null,
    joined: false,
    muted: false,
    deafened: false,
    audioError: null,
    audioStatus: null,
    shortcutStatus: null,
    speaking: [],
    toggleDeafen: () => {
      set(({ deafened }) => ({ deafened: !deafened }));
      syncMicrophoneMute();
    },
    sharing: false,
    remoteScreen: null,
    direct: "off",
    networkTest: { step: "idle" },
    error: null,
    hostArmedFor: null,

    attach: (ws, myId) => {
      me = myId;
      liveWs = ws;
      const prevClose = ws.onClose;
      ws.onClose = (code) => {
        if (liveWs === ws) liveWs = null;
        hostLost();
        prevClose(code);
      };
      if (platform.kind === "desktop") {
        unlistenHotkey?.();
        unlistenHotkey = null;
        const gen = ++attachGen;
        void listen("share-play://revoked", () => {
          if (host.armed === null) void get().revokeControl(ws);
          else hostLost("Remote control ended");
        }).then((off) => {
          if (gen === attachGen) unlistenHotkey = off;
          else off();
        });
      }
      const chatPush = ws.onPush;
      ws.onPush = (p) => {
        onPush(p, myId);
        chatPush(p);
      };
      if (get().current) {
        hangUpMedia();
        set({
          current: null,
          joined: false,
          sharing: false,
          remoteScreen: null,
          error: "Disconnected from the call",
        });
      }
    },

    call: (ws, conversationId) =>
      run(async () => {
        const reply = await ws.request({
          case: "callStart",
          value: createProto(CallStartSchema, { conversationId }),
        });
        if (reply.case !== "callResult" || !reply.value.call)
          throw new Error("Could not start the call");
        set(({ incoming }) => ({
          current: reply.value.call,
          incoming: incoming?.id === reply.value.call?.id ? null : incoming,
        }));
        await join(ws, { kind: "call", call: reply.value.call });
      }),

    joinFriend: async (ws, friendId) => {
      if (joiningFriend || get().current || pc || mic) return;
      joiningFriend = true;
      try {
        await run(() => join(ws, { kind: "friend", id: friendId }));
        if (get().current?.id === get().incoming?.id) set({ incoming: null });
      } finally {
        joiningFriend = false;
      }
    },

    accept: (ws) =>
      run(async () => {
        const call = get().incoming;
        if (!call) return;
        set({ incoming: null, current: call });
        await ws.request({
          case: "callAccept",
          value: createProto(CallAcceptSchema, { callId: call.id }),
        });
        await join(ws, { kind: "call", call });
      }),

    decline: (ws) =>
      run(async () => {
        const call = get().incoming;
        if (!call) return;
        set({ incoming: null });
        await ws.request({
          case: "callDecline",
          value: createProto(CallDeclineSchema, { callId: call.id }),
        });
      }),

    leave: (ws) =>
      run(async () => {
        const call = get().current;
        hangUpMedia();
        set({ current: null, joined: false, muted: false, sharing: false, remoteScreen: null });
        if (call)
          await ws.request({
            case: "callLeave",
            value: createProto(CallLeaveSchema, { callId: call.id }),
          });
      }),

    toggleMute: () => {
      const muted = !get().muted;
      set({ muted });
      syncMicrophoneMute();
    },

    toggleShare: async (ws) => {
      const sender = videoSender;
      if (!sender || picking) return;
      if (get().sharing) {
        await stopShare(ws);
        return;
      }
      picking = true;
      let picked: MediaStream;
      try {
        picked = await navigator.mediaDevices.getDisplayMedia({
          video: { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 60 } },
          audio: Boolean(screenAudioSender && useAudioSettings.getState().shareAudio),
        });
      } catch {
        return;
      } finally {
        picking = false;
      }
      if (videoSender !== sender) {
        for (const t of picked.getTracks()) t.stop();
        return;
      }
      screen = picked;
      const track = picked.getVideoTracks()[0];
      if (!track) {
        for (const t of picked.getTracks()) t.stop();
        screen = null;
        return;
      }
      const audio = picked.getAudioTracks()[0];
      set({
        audioError:
          useAudioSettings.getState().shareAudio && !audio
            ? "This share did not include audio."
            : null,
      });
      const settings = track.getSettings();
      screenSize = { width: settings.width ?? 0, height: settings.height ?? 0 };
      const controllable = settings.displaySurface === "monitor" && (await canHost());
      shareControllable = controllable;
      track.contentHint = "detail";
      track.onended = () => void stopShare(ws);
      if (pc === null || videoSender !== sender || screen !== picked) return;
      try {
        await announceShare(ws, true, controllable);
        if (screen !== picked || videoSender !== sender) return;
        onAir = picked;
        await routeMedia();
      } catch {
        await stopShare(ws);
        set({
          audioError: "Could not start sharing the screen. Check if someone is already sharing.",
        });
        return;
      }
      if (screen !== picked) return;
      set({ sharing: true });
    },

    requestControl: (ws, hostId) => sendControl(ws, CallControlAction.REQUEST, hostId),

    answerControl: async (ws, requestId, approval) => {
      const c = get().current?.control;
      if (!c || c.hostId !== me || c.granted || c.requestId !== requestId) return;
      if (approval) {
        try {
          await desktop("share_play_approve", {
            controllerId: c.controllerId.toString(),
            requestId: requestId.toString(),
            ...approval,
          });
        } catch (e) {
          disarm();
          set({ error: e instanceof Error ? e.message : String(e) });
          await sendControl(ws, CallControlAction.DENY, c.controllerId, requestId);
          return;
        }
      }
      if (!approval) disarm();
      await sendControl(
        ws,
        approval ? CallControlAction.GRANT : CallControlAction.DENY,
        c.controllerId,
        requestId,
      );
    },

    toggleLaser: async (ws) => {
      const call = get().current;
      if (!get().sharing || !call || me === undefined) return;
      laserOn = !call.laserUserIds.includes(me);
      await announceShare(ws, true, shareControllable);
    },

    revokeControl: async (ws) => {
      if (host.armed !== null) disarm();
      if (get().current?.control) await sendControl(ws, CallControlAction.REVOKE);
    },
  };
});

export { CallP2pAction, CallState };

export async function sendP2p(ws: WsClient, callId: bigint, action: CallP2pAction, requestId = 0n) {
  try {
    await ws.request({
      case: "callP2p",
      value: createProto(CallP2pSchema, { callId, action, requestId }),
    });
  } catch (e) {
    if (useCalls.getState().current?.id === callId)
      useCalls.setState({ error: e instanceof Error ? e.message : String(e) });
  }
}

export function testNetwork() {
  direct?.testNetwork();
}

function showScreen(call: Call | null) {
  const other = call?.sharingUserIds.some((id) => id !== me) ?? false;
  const remoteScreen = other ? (direct?.receiving ? directScreen : screenIn) : null;
  if (useCalls.getState().remoteScreen !== remoteScreen) useCalls.setState({ remoteScreen });
}

function syncDirect(call: Call | null) {
  const agreed = pc && call?.p2p?.accepted ? call.p2p : undefined;
  if (direct?.requestId === agreed?.requestId) return;
  closeDirect();
  const friend = call?.participantIds.find((id) => id !== me);
  if (call && agreed && friend !== undefined) {
    const { requestId, requesterId } = agreed;
    direct = new DirectLink(requestId, requesterId === me, stun, {
      signal: async (attempt, kind, sdp) => {
        await liveWs?.request({
          case: "callP2pSignal",
          value: createProto(CallP2pSignalSchema, {
            callId: call.id,
            requestId,
            attempt,
            kind: kind === "offer" ? CallSdpKind.OFFER : CallSdpKind.ANSWER,
            sdp,
          }),
        });
      },
      track: (slot, track) => {
        if (slot === "video") directScreen = new MediaStream([track]);
        else addSource(slot === "voice" ? directVoices : directStreams, friend, track);
      },
      changed: () => directChanged(),
      tested: (networkTest) => useCalls.setState({ networkTest }),
    });
  }
  directChanged();
}

function directChanged() {
  useCalls.setState({ direct: direct?.state ?? "off" });
  showScreen(useCalls.getState().current);
  routeMedia().catch((e: unknown) => console.warn("direct link", e));
}

function closeDirect() {
  direct?.close();
  direct = directScreen = null;
  for (const sources of [directVoices, directStreams]) {
    for (const source of sources.values()) source.playback.close();
    sources.clear();
  }
  useCalls.setState({ direct: "off" });
}

// INVARIANT: only one link carries our media, and each call sets every sender, so the last call wins.
async function routeMedia() {
  const server = { voice: micSender, video: videoSender, stream: screenAudioSender };
  const [active, idle] = direct?.live ? [direct.senders, server] : [server, direct?.senders];
  const tracks: Record<Slot, MediaStreamTrack | null | undefined> = {
    voice: mic?.track,
    video: onAir?.getVideoTracks()[0],
    stream: onAir?.getAudioTracks()[0],
  };
  if (active.video && tracks.video) streamTuner.begin(active.video, tracks.video);
  else streamTuner.stop();
  const sent = SLOTS.map(async (slot) => active[slot]?.replaceTrack(tracks[slot] ?? null));
  for (const slot of SLOTS) idle?.[slot]?.replaceTrack(null).catch(() => {});
  await Promise.all(sent);
}

function syncMicrophoneMute() {
  const { muted, deafened } = useCalls.getState();
  if (mic) mic.track.enabled = microphoneEnabled(muted, deafened);
}

async function answerAudioOffer(
  connection: RTCPeerConnection,
  channel: RTCDataChannel,
  sdp: string,
) {
  await connection.setRemoteDescription({ type: "offer", sdp });
  const sections = sdp.split("\r\nm=");
  const screenInput = sections.find(
    (section) => section.startsWith("audio ") && /^a=recvonly\r?$/m.test(section),
  );
  const inputMid = screenInput?.match(/^a=mid:([^\r\n]+)$/m)?.[1];
  if (!inputMid) throw new Error("Screen audio input was not offered");
  const transceivers = connection.getTransceivers();
  const input = transceivers.find((t) => t.mid === inputMid);
  if (!input) throw new Error("Screen audio input was not created");
  input.direction = "sendonly";
  const screenOutputs = new Set(
    transceivers.filter((t) => t.receiver.track.id.startsWith("screen-")).map((t) => t.mid),
  );
  const answer = await connection.createAnswer();
  const stereoSdp = answer.sdp
    ?.split("\r\nm=")
    .map((section) => {
      const mid = /^a=mid:([^\r\n]+)$/m.exec(section)?.[1];
      if (!mid || !screenOutputs.has(mid)) return section;
      return section.replace(/(^a=fmtp:\d+ [^\r\n]*useinbandfec=[^\r\n]*)/m, (line) =>
        line.includes(";stereo=") ? line : `${line};stereo=1`,
      );
    })
    .join("\r\nm=");
  await connection.setLocalDescription({ type: "answer", sdp: stereoSdp });
  if (pc !== connection || channel.readyState !== "open") return;
  modernAudio = true;
  legacyVoice.close();
  screenAudioSender = input.sender;
  channel.send(connection.localDescription?.sdp ?? "");
}

function attachRemoteAudio(track: MediaStreamTrack) {
  const identity = remoteTrackId.exec(track.id);
  const id = identity?.[2];
  if (!id) {
    if (!modernAudio) {
      updatePlayback();
      legacyVoice.attach(track);
    }
    return;
  }
  modernAudio = true;
  legacyVoice.close();
  addSource(identity[1] === "voice" ? voices : streamAudio, BigInt(id), track);
}

function addSource(sources: Map<bigint, RemoteAudio>, user: bigint, track: MediaStreamTrack) {
  sources.get(user)?.playback.close();
  const source: RemoteAudio = {
    playback: new CallPlayback(),
    lastSpeech: -Infinity,
    leveler: new VoiceLeveler(),
  };
  sources.set(user, source);
  updatePlayback();
  source.playback.attach(track);
  track.addEventListener(
    "ended",
    () => {
      if (sources.get(user) !== source) return;
      source.playback.close();
      sources.delete(user);
    },
    { once: true },
  );
}

function updatePlayback() {
  const { current, deafened, speaking } = useCalls.getState();
  const prefs = useAudioSettings.getState();
  const peer =
    current?.participantIds.find((id) => id !== me) ??
    (current?.callerId !== me ? current?.callerId : undefined);
  const voiceVolume = !deafened ? prefs.voiceVolume / 100 : 0;
  const legacyVolume =
    current && current.participantIds.length <= 2 && !isParticipantMuted(prefs, peer)
      ? (voiceVolume * participantVolume(prefs, peer)) / 100
      : 0;
  legacyVoice.configure(legacyVolume, prefs.outputId);
  const { people: eqPeople } = useVoiceEq.getState();
  legacyVoice.setEq(voiceEqFor(eqPeople, peer));

  const active: bigint[] = [];
  const now = performance.now();
  const elapsed = (now - lastPlaybackUpdate) / 1000;
  lastPlaybackUpdate = now;
  for (const [id, source] of [...voices, ...directVoices]) {
    const present = current?.participantIds.includes(id) ?? false;
    const volume =
      present && !isParticipantMuted(prefs, id)
        ? (voiceVolume * participantVolume(prefs, id)) / 100
        : 0;
    const { rms, peak } = source.playback.levels();
    if (present) source.leveler.update(rms, peak, elapsed, volume);
    if (present && rms >= 0.016) source.lastSpeech = now;
    if (volume > 0 && now - source.lastSpeech < 240 && !active.includes(id)) active.push(id);
    source.playback.configure(
      leveledVolume(volume, source.leveler, prefs.normalizeVoices),
      prefs.outputId,
    );
    source.playback.setEq(voiceEqFor(eqPeople, id));
  }
  const selected = current?.sharingUserIds.find((id) => id !== me);
  const ducking = prefs.duckStreams && active.length > 0 ? 0.3 : 1;
  for (const [id, source] of [...streamAudio, ...directStreams]) {
    const volume =
      !deafened && selected === id && current?.sharingUserIds.includes(id)
        ? (prefs.streamVolume / 100) * ducking
        : 0;
    source.playback.configure(volume, prefs.outputId);
  }
  if (speaking.length !== active.length || active.some((id, index) => speaking[index] !== id))
    useCalls.setState({ speaking: active });
}

function watchMicrophone(
  microphone: Microphone,
  prefs: ReturnType<typeof useAudioSettings.getState>,
) {
  stopVoiceActivation?.();
  stopVoiceActivation = startVoiceActivation(microphone, useAudioSettings.getState);
  const usingDefault = prefs.inputId && microphone.input.getSettings().deviceId !== prefs.inputId;
  const showStatus = () =>
    useCalls.setState({
      audioError: null,
      audioStatus:
        [
          usingDefault ? "Using the system microphone." : "",
          suppressionNotice(prefs.suppression, microphone.suppressor),
          !microphone.analyser
            ? "Microphone gain and voice activation are unavailable on this client."
            : "",
        ]
          .filter(Boolean)
          .join(" ") || null,
    });
  showStatus();
  microphone.onSuppressorChange = () => {
    if (mic === microphone) showStatus();
  };
  microphone.input.addEventListener(
    "ended",
    () => {
      if (mic === microphone) refreshMicrophone(true);
    },
    { once: true },
  );
}

function refreshMicrophone(allowDefault = false) {
  const sender = micSender;
  const generation = mediaGeneration;
  if (!sender) return;
  micChanges = micChanges
    .then(async () => {
      if (generation !== mediaGeneration) return;
      const prefs = useAudioSettings.getState();
      const next = await captureMicrophone(prefs, allowDefault);
      if (generation !== mediaGeneration) {
        next.close();
        return;
      }
      const { muted, deafened } = useCalls.getState();
      next.track.enabled = microphoneEnabled(muted, deafened);
      try {
        const live = direct?.live ? direct.senders.voice : undefined;
        await (live ?? sender).replaceTrack(next.track);
      } catch (error) {
        next.close();
        throw error;
      }
      if (generation !== mediaGeneration) {
        next.close();
        return;
      }
      mic?.close();
      mic = next;
      void routeMedia().catch(() => {});
      syncMicrophoneMute();
      if (mic.gain) mic.gain.gain.value = useAudioSettings.getState().inputVolume / 100;
      watchMicrophone(mic, prefs);
    })
    .catch((error: unknown) => {
      if (generation === mediaGeneration)
        useCalls.setState({
          audioError: error instanceof Error ? error.message : "Could not switch microphone",
        });
    });
}

useCalls.subscribe((state, previous) => {
  if (state.current !== previous.current && state.current)
    streamTuner.allow(PLAYABLE[state.current.h264] ?? []);
  if (state.current !== previous.current) syncDirect(state.current);
  if (state.current?.sharingUserIds.length) direct?.cancelNetworkTest();
  if (state.current !== previous.current || state.deafened !== previous.deafened) updatePlayback();
});

useVoiceEq.subscribe(() => updatePlayback());

useAudioSettings.subscribe((prefs, previous) => {
  updatePlayback();
  if (mic?.gain && prefs.inputVolume !== previous.inputVolume)
    mic.gain.gain.setTargetAtTime(prefs.inputVolume / 100, mic.gain.context.currentTime, 0.015);
  if (prefs.suppressionStrength !== previous.suppressionStrength)
    mic?.setStrength(prefs.suppressionStrength);
  if (captureChanged(prefs, previous)) refreshMicrophone();
  if (prefs.inputMode !== previous.inputMode || prefs.pushKey !== previous.pushKey) {
    resetPushToTalk();
    updateShortcut();
  }
});

function captureChanged(prefs: AudioPreferences, previous: AudioPreferences) {
  return (
    prefs.inputId !== previous.inputId ||
    prefs.suppression !== previous.suppression ||
    prefs.echoCancellation !== previous.echoCancellation ||
    prefs.autoGainControl !== previous.autoGainControl
  );
}

function microphoneEnabled(muted: boolean, deafened: boolean) {
  return !muted && !deafened && (useAudioSettings.getState().inputMode !== "push" || shortcutDown);
}

function resetPushToTalk() {
  window.clearTimeout(releaseTimer);
  shortcutDown = false;
  syncMicrophoneMute();
}

function setPushToTalk(pressed: boolean) {
  window.clearTimeout(releaseTimer);
  if (pressed) {
    shortcutDown = true;
    syncMicrophoneMute();
  } else {
    releaseTimer = window.setTimeout(resetPushToTalk, useAudioSettings.getState().releaseDelay);
  }
}

function bindPushToTalk() {
  const controller = new AbortController();
  const { signal } = controller;
  let unlisten: (() => void) | undefined;
  function key(event: KeyboardEvent) {
    const prefs = useAudioSettings.getState();
    if (shortcutKey || prefs.inputMode !== "push" || event.code !== prefs.pushKey) return;
    if (
      event.type === "keydown" &&
      (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey)
    )
      return;
    event.preventDefault();
    if (!event.repeat) setPushToTalk(event.type === "keydown");
  }
  window.addEventListener("keydown", key, { signal });
  window.addEventListener("keyup", key, { signal });
  window.addEventListener("blur", resetPushToTalk, { signal });
  if (platform.kind === "desktop")
    void listen("voice://push-to-talk", (payload) => {
      const [key, pressed] = payload as [string, boolean];
      if (!signal.aborted && shortcutKey === key) setPushToTalk(pressed);
    })
      .then((off) => {
        if (signal.aborted) off();
        else unlisten = off;
      })
      .catch(() => {});
  stopShortcutEvents = () => {
    controller.abort();
    unlisten?.();
  };
}

function updateShortcut() {
  if (platform.kind !== "desktop") return;
  const prefs = useAudioSettings.getState();
  const key = mic && prefs.inputMode === "push" ? prefs.pushKey : null;
  shortcutKey = null;
  shortcutUpdates = shortcutUpdates.then(async () => {
    try {
      await desktop("voice_shortcut", { key });
      const latest = useAudioSettings.getState();
      if (key && mic && latest.inputMode === "push" && latest.pushKey === key) {
        shortcutKey = key;
        useCalls.setState({ shortcutStatus: null });
      }
    } catch {
      useCalls.setState({
        shortcutStatus: key
          ? "Global shortcut unavailable. Push-to-talk works while the app is focused."
          : null,
      });
    }
  });
}
