import type { NotificationEvent } from "@/api/notification-events";

import {
  callNotification,
  chooseChannel,
  Deduper,
  friendGameNotification,
  friendRequestNotification,
  type LocalPrefs,
  messageNotification,
  type NotificationSpec,
  type ServerPrefs,
  type Snapshot,
  startedGames,
  TTL,
} from "./policy";

export interface EngineDeps {
  myId: string;
  nameFor: (userId: string) => string;
  groupName: (conversationId: bigint) => string | undefined;
  isBlocked: (userId: string) => boolean;
  doNotDisturb: () => boolean;
  focused: () => boolean;
  viewing: (conversationId: bigint) => boolean;
  prefs: () => Promise<ServerPrefs>;
  local: () => LocalPrefs;
  isMuted: (conversationId: bigint) => Promise<boolean>;
  osAvailable: () => boolean;
  showOs: (spec: NotificationSpec, silent: boolean) => void;
  closeOs: (tag: string) => void;
  showInApp: (spec: NotificationSpec) => void;
  dismissInApp: (tag: string) => void;
}

export function createEngine(deps: EngineDeps) {
  const dedupe = new Deduper();
  let known: Snapshot | null = null;

  async function deliver(spec: NotificationSpec, extraGate?: () => Promise<boolean>) {
    if (deps.doNotDisturb()) return;
    const prefs = await deps.prefs();
    if (!prefs[spec.category]) return;
    if (extraGate && !(await extraGate())) return;
    // WARN: claim after every async gate, so a suppressed event never burns its dedupe key.
    if (deps.doNotDisturb() || !dedupe.claim(spec.key, TTL[spec.category])) return;
    const local = deps.local();
    const channel = chooseChannel({
      category: spec.category,
      focused: deps.focused(),
      osAvailable: local.desktop && deps.osAvailable(),
    });
    if (channel === "os") deps.showOs(spec, !local.sound);
    else if (channel === "in-app") deps.showInApp(spec);
  }

  function clear(tag: string) {
    deps.closeOs(tag);
    deps.dismissInApp(tag);
  }

  async function onEvent(e: NotificationEvent) {
    const preview = deps.local().preview;
    switch (e.kind) {
      case "message": {
        if (e.authorId === deps.myId || deps.isBlocked(e.authorId)) return;
        if (deps.viewing(e.conversationId)) return;
        const spec = messageNotification(
          {
            ...e,
            authorName: deps.nameFor(e.authorId),
            groupName: deps.groupName(e.conversationId),
          },
          preview,
        );
        await deliver(spec, async () => !(await deps.isMuted(e.conversationId)));
        return;
      }
      case "read":
        clear(`conv:${e.conversationId}`);
        return;
      case "call":
        if (e.callerId === deps.myId || deps.isBlocked(e.callerId)) return;
        await deliver(
          callNotification(
            e.callId,
            e.conversationId,
            e.callerId,
            deps.nameFor(e.callerId),
            preview,
          ),
        );
        return;
      case "call-over":
        clear(`call:${e.callId}`);
        return;
      case "friend-request":
        if (deps.isBlocked(e.userId)) return;
        await deliver(
          friendRequestNotification(e.userId, e.name || deps.nameFor(e.userId), preview),
        );
        return;
      case "friend-request-over":
        clear(`friend-request:${e.userId}`);
        return;
    }
  }

  // WARN: snapshot is null while loading or stale; diffing that placeholder would re-announce games.
  async function onActivity(snapshot: Snapshot | null) {
    if (!snapshot) return;
    const started = startedGames(known, snapshot);
    known = snapshot;
    const preview = deps.local().preview;
    for (const game of started) {
      if (deps.isBlocked(game.userId)) continue;
      await deliver(friendGameNotification(game, deps.nameFor(game.userId), preview));
    }
  }

  return { onEvent, onActivity };
}
