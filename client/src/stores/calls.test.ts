import { create } from "@bufbuild/protobuf";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const desktop = vi.hoisted(() => ({ revoked: () => {} }));

vi.mock("./auth", () => ({ useAuth: {} }));
vi.mock("../call/callAudio", () => ({
  CallPlayback: vi.fn(function () {
    return { configure: () => Promise.resolve(), setEq: vi.fn(), close: vi.fn() };
  }),
  captureMicrophone: vi.fn(),
}));
vi.mock("../platform", () => ({ platform: { kind: "desktop" } }));
vi.mock("../platform/desktop", () => ({
  isDesktop: true,
  invoke: () => Promise.resolve(null),
  listen: (_event: string, cb: () => void) => {
    desktop.revoked = cb;
    return Promise.resolve(() => {});
  },
}));

import type { WsClient } from "../api/ws";
import { captureMicrophone, type Microphone } from "../call/callAudio";
import { CallControlAction, CallSchema, CallUpdatedSchema } from "../gen/v1/calls_pb";
import { useCalls } from "./calls";

const ME = 1n;
const FRIEND = 2n;

function callWith(granted: boolean, grantId: bigint) {
  return create(CallSchema, {
    id: 9n,
    participantIds: [ME, FRIEND],
    control: { hostId: ME, controllerId: FRIEND, granted, grantId, requestId: 4n },
  });
}

function connect() {
  const sent: CallControlAction[] = [];
  const request = (_kind: string, value: { action: CallControlAction }) => {
    sent.push(value.action);
    return Promise.resolve({ case: "callResult", value: {} });
  };
  const ws = { request, onPush: () => {}, onClose: () => {} } as unknown as WsClient;
  useCalls.getState().attach(ws, ME);
  return { ws, sent };
}

beforeEach(() => useCalls.setState({ current: null, sharing: false, hostArmedFor: null }));

it("sends one revoke when the hotkey ends an armed session", () => {
  const { ws, sent } = connect();
  const call = callWith(true, 5n);
  useCalls.setState({ current: call, sharing: true });
  ws.onPush({ case: "callUpdated", value: create(CallUpdatedSchema, { call }) });
  expect(useCalls.getState().hostArmedFor).toBe(FRIEND);

  desktop.revoked();

  expect(sent).toEqual([CallControlAction.REVOKE]);
  expect(useCalls.getState().hostArmedFor).toBeNull();
});

it("still revokes when the hotkey fires before the session is armed", () => {
  const { sent } = connect();
  useCalls.setState({ current: callWith(false, 0n), sharing: true });

  desktop.revoked();

  expect(sent).toEqual([CallControlAction.REVOKE]);
});

it("resets mute on leave but preserves it when a reconnect interrupts the call", async () => {
  vi.stubGlobal("window", globalThis);
  try {
    const { ws } = connect();
    const active = { current: callWith(false, 0n), sharing: true, joined: true, muted: true };
    useCalls.setState(active);
    await useCalls.getState().leave(ws);
    const ended = { current: null, joined: false, sharing: false, remoteScreen: null };
    expect(useCalls.getState()).toMatchObject({ ...ended, muted: false, error: null });

    useCalls.setState(active);
    connect();
    expect(useCalls.getState()).toMatchObject({
      ...ended,
      muted: true,
      error: "Disconnected from the call",
    });
  } finally {
    vi.unstubAllGlobals();
  }
});

describe("switching calls", () => {
  const first = create(CallSchema, { id: 20n, conversationId: 7n });
  const second = create(CallSchema, { id: 21n, conversationId: 8n });
  const capture = vi.mocked(captureMicrophone);

  function recordingWs() {
    const sent: { kind: string; callId?: bigint }[] = [];
    const request = (kind: string, value: { callId?: bigint }) => {
      sent.push({ kind, callId: value.callId });
      if (kind === "callAccept") return Promise.reject(new Error("call not found"));
      return Promise.resolve({ case: "callResult", value: { call: second } });
    };
    return { ws: { request } as unknown as WsClient, sent };
  }

  beforeEach(() => {
    vi.stubGlobal("window", globalThis);
    useCalls.setState({ current: first, incoming: second, muted: true, error: null });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("keeps the current call and the ringing one when the microphone fails", async () => {
    capture.mockRejectedValueOnce(new Error("No microphone found"));
    const { ws, sent } = recordingWs();

    await useCalls.getState().accept(ws);

    expect(sent).toEqual([]);
    expect(useCalls.getState()).toMatchObject({
      current: first,
      incoming: second,
      error: "No microphone found",
    });
  });

  it("rings nobody when the caller's microphone fails", async () => {
    capture.mockRejectedValueOnce(new Error("No microphone found"));
    useCalls.setState({ current: null });
    const { ws, sent } = recordingWs();

    await useCalls.getState().call(ws, 8n);

    expect(sent).toEqual([]);
  });

  it("leaves the first call before answering, and leaves the second if that fails", async () => {
    const close = vi.fn();
    capture.mockResolvedValueOnce({ close } as unknown as Microphone);
    const { ws, sent } = recordingWs();

    await useCalls.getState().accept(ws);

    expect(sent).toEqual([
      { kind: "callLeave", callId: 20n },
      { kind: "callAccept", callId: 21n },
      { kind: "callLeave", callId: 21n },
    ]);
    expect(close).toHaveBeenCalled();
    expect(useCalls.getState()).toMatchObject({ current: null, error: "call not found" });
  });
});
