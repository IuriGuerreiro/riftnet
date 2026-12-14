import { z } from "zod";

export const serverPrefs = z.object({
  messages: z.boolean(),
  incoming_calls: z.boolean(),
  friend_requests: z.boolean(),
  friend_activity: z.boolean().default(true),
});
export type ServerPrefs = z.infer<typeof serverPrefs>;
export type Category = keyof ServerPrefs;

export const DEFAULT_SERVER_PREFS: ServerPrefs = {
  messages: true,
  incoming_calls: true,
  friend_requests: true,
  friend_activity: true,
};

export type PreviewMode = "full" | "sender" | "hidden";

export const localPrefs = z.object({
  preview: z.enum(["full", "sender", "hidden"]).catch("full"),
  desktop: z.boolean().catch(true),
  sound: z.boolean().catch(true),
});
export type LocalPrefs = z.infer<typeof localPrefs>;
export const DEFAULT_LOCAL_PREFS: LocalPrefs = { preview: "full", desktop: true, sound: true };

export type Target =
  { kind: "conversation"; id: bigint } | { kind: "requests" } | { kind: "friends" };

export interface NotificationSpec {
  category: Category;
  key: string;
  tag: string;
  title: string;
  body: string;
  userId?: string;
  target: Target;
}

export const APP_NAME = "Riftnet";
const MAX_BODY = 140;

function clip(text: string, max = MAX_BODY): string {
  const flat = text.replaceAll(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

export interface MessageInput {
  messageId: bigint;
  conversationId: bigint;
  authorId: string;
  authorName: string;
  groupName?: string;
  text: string;
  attachments: number;
  encrypted: boolean;
}

export function messageNotification(m: MessageInput, preview: PreviewMode): NotificationSpec {
  const base = {
    category: "messages" as const,
    key: `msg:${m.messageId}`,
    tag: `conv:${m.conversationId}`,
    target: { kind: "conversation" as const, id: m.conversationId },
  };
  if (preview === "hidden") return { ...base, title: APP_NAME, body: "You have a new message" };
  const title = m.groupName ? `${m.authorName} in ${m.groupName}` : m.authorName;
  let body = "New message";
  if (preview === "full") {
    const text = m.encrypted ? "" : clip(m.text);
    if (m.encrypted) body = "Sent an encrypted message";
    else if (text) body = text;
    else if (m.attachments === 1) body = "Sent an attachment";
    else if (m.attachments > 1) body = `Sent ${m.attachments} attachments`;
  }
  return { ...base, title, body, userId: m.authorId };
}

export function callNotification(
  callId: bigint,
  conversationId: bigint,
  callerId: string,
  callerName: string,
  preview: PreviewMode,
): NotificationSpec {
  return {
    category: "incoming_calls",
    key: `call:${callId}`,
    tag: `call:${callId}`,
    title: preview === "hidden" ? APP_NAME : callerName,
    body: preview === "hidden" ? "Someone is calling you" : "Is calling you",
    userId: preview === "hidden" ? undefined : callerId,
    target: { kind: "conversation", id: conversationId },
  };
}

export function friendRequestNotification(
  userId: string,
  name: string,
  preview: PreviewMode,
): NotificationSpec {
  return {
    category: "friend_requests",
    key: `friend-request:${userId}`,
    tag: `friend-request:${userId}`,
    title: preview === "hidden" ? APP_NAME : name,
    body: preview === "hidden" ? "You have a new friend request" : "Sent you a friend request",
    userId: preview === "hidden" ? undefined : userId,
    target: { kind: "requests" },
  };
}

export interface StartedGame {
  userId: string;
  label: string;
  streaming: boolean;
}

export function friendGameNotification(
  game: StartedGame,
  name: string,
  preview: PreviewMode,
): NotificationSpec {
  const verb = game.streaming ? "streaming" : "playing";
  return {
    category: "friend_activity",
    key: `game:${game.userId}:${game.label}`,
    tag: `game:${game.userId}`,
    title: preview === "hidden" ? APP_NAME : name,
    body:
      preview === "hidden"
        ? "A friend started playing"
        : preview === "sender"
          ? `Started ${verb}`
          : `Started ${verb} ${clip(game.label, 64)}`,
    userId: preview === "hidden" ? undefined : game.userId,
    target: { kind: "friends" },
  };
}

export type Snapshot = Record<string, { label: string; streaming: boolean }>;

// WARN: the first full snapshot is only a baseline, or every login announces running games.
export function startedGames(known: Snapshot | null, next: Snapshot): StartedGame[] {
  if (!known) return [];
  const started: StartedGame[] = [];
  for (const [userId, a] of Object.entries(next)) {
    if (a.label && known[userId]?.label !== a.label)
      started.push({ userId, label: a.label, streaming: a.streaming });
  }
  return started;
}

export type Channel = "os" | "in-app" | "none";

export interface ChannelInput {
  category: Category;
  focused: boolean;
  osAvailable: boolean;
}

export function chooseChannel({ category, focused, osAvailable }: ChannelInput): Channel {
  if (!focused && osAvailable) return "os";
  if (category === "incoming_calls") return "none";
  return "in-app";
}

export const TTL: Record<Category, number> = {
  messages: 24 * 60 * 60_000,
  incoming_calls: 10 * 60_000,
  friend_requests: 10 * 60_000,
  friend_activity: 30 * 60_000,
};

export class Deduper {
  private seen = new Map<string, number>();

  constructor(
    private readonly max = 1000,
    private readonly now: () => number = Date.now,
  ) {}

  claim(key: string, ttlMs: number): boolean {
    const now = this.now();
    const expires = this.seen.get(key);
    if (expires !== undefined && expires > now) return false;
    this.seen.delete(key);
    this.seen.set(key, now + ttlMs);
    for (const oldest of this.seen.keys()) {
      if (this.seen.size <= this.max) break;
      this.seen.delete(oldest);
    }
    return true;
  }

  forget(key: string) {
    this.seen.delete(key);
  }
}
