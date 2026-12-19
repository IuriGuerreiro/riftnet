import { create } from "@bufbuild/protobuf";
import { beforeEach, expect, it, vi } from "vitest";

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
