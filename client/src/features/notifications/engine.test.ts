import { describe, expect, it, vi } from "vitest";

import type { NotificationEvent } from "@/api/notification-events";

import { createEngine, type EngineDeps } from "./engine";
import { DEFAULT_LOCAL_PREFS, DEFAULT_SERVER_PREFS, type ServerPrefs } from "./policy";

function setup(overrides: Partial<EngineDeps> & { server?: Partial<ServerPrefs> } = {}) {
  const deps: EngineDeps = {
    myId: "1",
    nameFor: (id) => (id === "2" ? "Ana" : "Someone"),
    groupName: () => "",
    isBlocked: () => false,
    doNotDisturb: () => false,
    focused: () => false,
    viewing: () => false,
    prefs: () => Promise.resolve({ ...DEFAULT_SERVER_PREFS, ...overrides.server }),
    local: () => DEFAULT_LOCAL_PREFS,
    isMuted: () => Promise.resolve(false),
    osAvailable: () => true,
    showOs: vi.fn(),
    closeOs: vi.fn(),
    showInApp: vi.fn(),
    dismissInApp: vi.fn(),
    ...overrides,
  };
  return { deps, engine: createEngine(deps) };
}

const message = (): NotificationEvent => ({
  kind: "message",
  messageId: 10n,
  conversationId: 5n,
  authorId: "2",
  text: "hi",
  attachments: 0,
  encrypted: false,
});

const incomingCall = (): NotificationEvent => ({
  kind: "call",
  callId: 7n,
  conversationId: 5n,
  callerId: "2",
});

const friendRequest: NotificationEvent = { kind: "friend-request", userId: "2", name: "Ana" };

describe("notification engine", () => {
  it("sends a background message to the OS with a click target", async () => {
    const { deps, engine } = setup();
    await engine.onEvent(message());
    expect(deps.showOs).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Ana",
        body: "hi",
        tag: "conv:5",
        target: { kind: "conversation", id: 5n },
      }),
      false,
    );
  });

  it("shows a toast instead when the window is focused", async () => {
    const { deps, engine } = setup({ focused: () => true });
    await engine.onEvent(message());
    expect(deps.showInApp).toHaveBeenCalledOnce();
    expect(deps.showOs).not.toHaveBeenCalled();
  });

  it("deduplicates the same message", async () => {
    const { deps, engine } = setup();
    await engine.onEvent(message());
    await engine.onEvent(message());
    expect(deps.showOs).toHaveBeenCalledOnce();
  });

  it.each([
    ["own messages", { myId: "2" }],
    ["blocked authors", { isBlocked: () => true }],
    ["the open chat", { viewing: () => true }],
    ["muted chats", { isMuted: () => Promise.resolve(true) }],
    ["do not disturb", { doNotDisturb: () => true }],
    ["a disabled category", { server: { messages: false } }],
  ] as const)("skips %s", async (_name, overrides) => {
    const { deps, engine } = setup(overrides);
    await engine.onEvent(message());
    expect(deps.showOs).not.toHaveBeenCalled();
    expect(deps.showInApp).not.toHaveBeenCalled();
  });

  it("does not burn the dedupe key while muted", async () => {
    let muted = true;
    const { deps, engine } = setup({ isMuted: () => Promise.resolve(muted) });
    await engine.onEvent(message());
    muted = false;
    await engine.onEvent(message());
    expect(deps.showOs).toHaveBeenCalledOnce();
  });

  it("honours sound and desktop device settings", async () => {
    const quiet = setup({ local: () => ({ ...DEFAULT_LOCAL_PREFS, sound: false }) });
    await quiet.engine.onEvent(message());
    expect(quiet.deps.showOs).toHaveBeenCalledWith(expect.anything(), true);

    const noPopups = setup({ local: () => ({ ...DEFAULT_LOCAL_PREFS, desktop: false }) });
    await noPopups.engine.onEvent(message());
    expect(noPopups.deps.showOs).not.toHaveBeenCalled();
    expect(noPopups.deps.showInApp).toHaveBeenCalledOnce();
  });

  it("clears a message alert once the chat is read", async () => {
    const { deps, engine } = setup();
    await engine.onEvent({ kind: "read", conversationId: 5n });
    expect(deps.closeOs).toHaveBeenCalledWith("conv:5");
  });

  it("rings in the background and clears when the call ends", async () => {
    const { deps, engine } = setup();
    await engine.onEvent(incomingCall());
    expect(deps.showOs).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Incoming call", body: "Ana is calling you" }),
      false,
    );
    await engine.onEvent({ kind: "call-over", callId: 7n });
    expect(deps.closeOs).toHaveBeenCalledWith("call:7");
  });

  it("leaves foreground calls to the ringing prompt", async () => {
    const { deps, engine } = setup({ focused: () => true });
    await engine.onEvent(incomingCall());
    expect(deps.showOs).not.toHaveBeenCalled();
    expect(deps.showInApp).not.toHaveBeenCalled();
  });

  it("respects the calls category", async () => {
    const { deps, engine } = setup({ server: { incoming_calls: false } });
    await engine.onEvent(incomingCall());
    expect(deps.showOs).not.toHaveBeenCalled();
  });

  it("notifies incoming friend requests and clears them once handled", async () => {
    const { deps, engine } = setup();
    await engine.onEvent(friendRequest);
    await engine.onEvent(friendRequest);
    expect(deps.showOs).toHaveBeenCalledOnce();
    expect(deps.showOs).toHaveBeenCalledWith(
      expect.objectContaining({ target: { kind: "requests" } }),
      false,
    );
    await engine.onEvent({ kind: "friend-request-over", userId: "2" });
    expect(deps.closeOs).toHaveBeenCalledWith("friend-request:2");
  });

  it("announces games started after the baseline", async () => {
    const { deps, engine } = setup();
    await engine.onActivity({ "2": { label: "Chess", streaming: false } });
    expect(deps.showOs).not.toHaveBeenCalled();
    await engine.onActivity(null);
    await engine.onActivity({ "2": { label: "Chess", streaming: false } });
    expect(deps.showOs).not.toHaveBeenCalled();
    await engine.onActivity({ "2": { label: "Go", streaming: false } });
    expect(deps.showOs).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Ana", body: "Started playing Go" }),
      false,
    );
  });

  it("does not repeat a game when a friend flaps between snapshots", async () => {
    const { deps, engine } = setup();
    await engine.onActivity({});
    await engine.onActivity({ "2": { label: "Go", streaming: false } });
    await engine.onActivity({});
    await engine.onActivity({ "2": { label: "Go", streaming: false } });
    expect(deps.showOs).toHaveBeenCalledOnce();
  });

  it("respects the friend activity category", async () => {
    const { deps, engine } = setup({ server: { friend_activity: false } });
    await engine.onActivity({});
    await engine.onActivity({ "2": { label: "Go", streaming: false } });
    expect(deps.showOs).not.toHaveBeenCalled();
  });
});
