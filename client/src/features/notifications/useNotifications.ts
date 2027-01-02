import { useEffect, useRef } from "react";

import { notificationEvent } from "@/api/notification-events";
import { useOpenPlace } from "@/features/shell/useOpen";
import { useActivity } from "@/stores/activity";
import { isGroup, useChat } from "@/stores/chat";
import { useConnection } from "@/stores/connection";
import { PresenceStatus, usePresence } from "@/stores/presence";
import { nameOf, useProfiles } from "@/stores/profiles";
import { useSafety } from "@/stores/safety";
import { useUi } from "@/stores/ui";

import { createOsDelivery, osPermission, useToasts } from "./deliver";
import { createEngine } from "./engine";
import type { Snapshot, Target } from "./policy";
import { useNotificationPrefs } from "./prefs";

function focused() {
  return document.visibilityState === "visible" && document.hasFocus();
}

function snapshotOf(state: ReturnType<typeof useActivity.getState>): Snapshot | null {
  if (!state.loaded) return null;
  const out: Snapshot = {};
  for (const [id, a] of Object.entries(state.byId))
    out[id] = { label: a.label, streaming: a.streaming };
  return out;
}

export function useOpenTarget() {
  const go = useOpenPlace();
  return (target: Target) => {
    if (target.kind === "conversation") go.conversation(target.id);
    else {
      go.friends();
      if (target.kind === "requests") useUi.getState().setHomeTab("requests");
    }
  };
}

export function useNotifications() {
  const ws = useConnection((s) => s.ws);
  const me = useConnection((s) => s.user);
  const open = useOpenTarget();
  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  });

  const myId = me?.id.toString();
  useEffect(() => {
    if (!ws || !myId) return;
    const os = createOsDelivery((target) => openRef.current(target));
    const prefs = useNotificationPrefs.getState;
    const engine = createEngine({
      myId,
      nameFor: (id) => nameOf(useProfiles.getState().byId[id]),
      groupName: (id) => {
        const c = useChat.getState().conversations.find((x) => x.id === id);
        return c && isGroup(c) ? c.name || "a group" : undefined;
      },
      isBlocked: (id) => useSafety.getState().blocked.some((b) => b.id === id),
      doNotDisturb: () => usePresence.getState().statuses[myId] === PresenceStatus.DO_NOT_DISTURB,
      focused,
      viewing: (id) =>
        focused() &&
        useUi.getState().view === "chat" &&
        useChat.getState().selected === id &&
        !new URLSearchParams(window.location.search).has("server"),
      prefs: () => prefs().load(),
      local: () => prefs().local,
      isMuted: (id) => prefs().isMuted(id),
      osAvailable: () => osPermission() === "granted",
      showOs: os.show,
      closeOs: os.close,
      showInApp: (spec) => useToasts.getState().show(spec),
      dismissInApp: (tag) => useToasts.getState().dismiss(tag),
    });
    void prefs().load();
    const stopPush = ws.addPushListener((payload) => {
      const event = notificationEvent(payload, myId);
      if (event) void engine.onEvent(event);
    });
    void engine.onActivity(snapshotOf(useActivity.getState()));
    const stopActivity = useActivity.subscribe((state, previous) => {
      if (state.byId !== previous.byId || state.loaded !== previous.loaded)
        void engine.onActivity(snapshotOf(state));
    });
    return () => {
      stopPush();
      stopActivity();
      os.stop();
    };
  }, [ws, myId]);

  // WARN: a new account must not inherit the previous one's cached categories or mutes.
  useEffect(
    () => () => {
      useNotificationPrefs.getState().reset();
      useToasts.getState().clear();
    },
    [myId],
  );
}
