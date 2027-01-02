import { describe, expect, it } from "vitest";

import {
  callNotification,
  chooseChannel,
  Deduper,
  friendGameNotification,
  friendRequestNotification,
  localPrefs,
  type MessageInput,
  messageNotification,
  serverPrefs,
  startedGames,
} from "./policy";

const message: MessageInput = {
  messageId: 9n,
  conversationId: 4n,
  authorId: "2",
  authorName: "Ana",
  text: "  see you\n at   eight  ",
  attachments: 0,
  encrypted: false,
};

describe("message privacy", () => {
  it("shows sender and a flattened preview in full mode", () => {
    const n = messageNotification(message, "full");
    expect(n).toMatchObject({
      title: "Ana",
      body: "see you at eight",
      tag: "conv:4",
      key: "msg:9",
    });
    expect(n.target).toEqual({ kind: "conversation", id: 4n });
  });

  it("names the group", () => {
    expect(messageNotification({ ...message, groupName: "Raid" }, "full").title).toBe(
      "Ana in Raid",
    );
  });

  it("hides the text in sender mode", () => {
    expect(messageNotification(message, "sender")).toMatchObject({
      title: "Ana",
      body: "New message",
    });
  });

  it("hides everything identifying in hidden mode", () => {
    const n = messageNotification({ ...message, groupName: "Raid" }, "hidden");
    expect(n.title).toBe("Riftnet");
    expect(n.body).not.toContain("see you");
    expect(n.userId).toBeUndefined();
  });

  it("never previews encrypted content and describes attachments", () => {
    expect(messageNotification({ ...message, encrypted: true }, "full").body).toBe(
      "Sent an encrypted message",
    );
    expect(messageNotification({ ...message, text: "", attachments: 2 }, "full").body).toBe(
      "Sent 2 attachments",
    );
  });

  it("truncates long messages", () => {
    const body = messageNotification({ ...message, text: "x".repeat(500) }, "full").body;
    expect(body.length).toBe(140);
    expect(body.endsWith("…")).toBe(true);
  });

  it("hides names on calls, requests and games in hidden mode", () => {
    const call = callNotification(1n, 4n, "2", "Ana", "hidden");
    expect(`${call.title} ${call.body}`).not.toContain("Ana");
    const request = friendRequestNotification("2", "Ana", "hidden");
    expect(`${request.title} ${request.body}`).not.toContain("Ana");
    const game = friendGameNotification(
      { userId: "2", label: "Chess", streaming: false },
      "Ana",
      "hidden",
    );
    expect(`${game.title} ${game.body}`).not.toMatch(/Ana|Chess/);
    expect(
      friendGameNotification({ userId: "2", label: "Chess", streaming: true }, "Ana", "full").body,
    ).toBe("Started streaming Chess");
  });
});

describe("channel choice", () => {
  it("uses OS popups in the background and toasts in the foreground", () => {
    expect(chooseChannel({ category: "messages", focused: false, osAvailable: true })).toBe("os");
    expect(chooseChannel({ category: "messages", focused: true, osAvailable: true })).toBe(
      "in-app",
    );
    expect(chooseChannel({ category: "messages", focused: false, osAvailable: false })).toBe(
      "in-app",
    );
  });

  it("leaves foreground calls to the ringing prompt", () => {
    expect(chooseChannel({ category: "incoming_calls", focused: true, osAvailable: true })).toBe(
      "none",
    );
    expect(chooseChannel({ category: "incoming_calls", focused: false, osAvailable: true })).toBe(
      "os",
    );
  });
});

describe("dedupe", () => {
  it("claims a key once per TTL", () => {
    let now = 0;
    const d = new Deduper(10, () => now);
    expect(d.claim("a", 100)).toBe(true);
    expect(d.claim("a", 100)).toBe(false);
    now = 101;
    expect(d.claim("a", 100)).toBe(true);
  });

  it("stays bounded, dropping the oldest keys", () => {
    const d = new Deduper(2, () => 0);
    d.claim("a", 1000);
    d.claim("b", 1000);
    d.claim("c", 1000);
    expect(d.claim("a", 1000)).toBe(true);
    expect(d.claim("c", 1000)).toBe(false);
  });
});

describe("started games", () => {
  it("treats the first snapshot as a baseline", () => {
    expect(startedGames(null, { "2": { label: "Chess", streaming: false } })).toEqual([]);
  });

  it("reports new and changed games only", () => {
    const known = {
      "2": { label: "Chess", streaming: false },
      "3": { label: "Go", streaming: false },
    };
    const next = {
      "2": { label: "Chess", streaming: false },
      "3": { label: "Poker", streaming: true },
      "4": { label: "Darts", streaming: false },
      "5": { label: "", streaming: false },
    };
    expect(startedGames(known, next)).toEqual([
      { userId: "3", label: "Poker", streaming: true },
      { userId: "4", label: "Darts", streaming: false },
    ]);
  });
});

describe("pref parsing", () => {
  it("defaults friend activity for older servers", () => {
    expect(
      serverPrefs.parse({ messages: true, incoming_calls: false, friend_requests: true }),
    ).toEqual({
      messages: true,
      incoming_calls: false,
      friend_requests: true,
      friend_activity: true,
    });
  });

  it("repairs corrupt local prefs", () => {
    expect(localPrefs.parse({ preview: "nope", desktop: "yes" })).toEqual({
      preview: "full",
      desktop: true,
      sound: true,
    });
  });
});
