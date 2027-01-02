import { mkdtempSync, readFileSync, rmSync, existsSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";

import { sessionHandler } from "./session.mjs";

const session = {
  access_token: "access",
  refresh_token: "refresh",
  access_expires_at: 1700000000,
  user: { id: "1", username: "test" },
};
const dirs = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function setup() {
  const dir = mkdtempSync(join(tmpdir(), "riftnet-session-"));
  dirs.push(dir);
  const file = join(dir, "session.bin");
  const frame = { url: "app://riftnet/login" };
  const sender = { mainFrame: frame };
  const storage = {
    isEncryptionAvailable: vi.fn(() => true),
    getSelectedStorageBackend: vi.fn(() => "gnome_libsecret"),
    encryptString: vi.fn((s) => Buffer.from(s).reverse()),
    decryptString: vi.fn((b) => b.reverse().toString()),
  };
  const handle = sessionHandler(sender, file, storage, "linux");
  function call(op, value, overrides) {
    const event = { sender, senderFrame: frame, ...overrides };
    handle(event, op, value);
    return event.returnValue;
  }
  return { file, frame, storage, call };
}

it("stores only the encrypted result and orders rotation before logout", () => {
  const { file, storage, call } = setup();
  expect(call("load")).toBeNull();
  expect(call("save", session)).toBe(true);
  expect(readFileSync(file)).toEqual(storage.encryptString.mock.results[0].value);
  expect(call("load")).toEqual(session);
  call("save", { ...session, refresh_token: "rotated" });
  expect(call("load").refresh_token).toBe("rotated");
  call("save", null);
  expect(call("load")).toBeNull();
  expect(existsSync(file)).toBe(false);
});

it("rejects foreign windows, subframes, lookalike origins and unrelated operations", () => {
  const { frame, call } = setup();
  call("save", session);
  for (const source of [{ sender: {} }, { senderFrame: { ...frame } }, { senderFrame: null }]) {
    expect(call("load", undefined, source)).toBeNull();
    call("save", null, source);
  }
  frame.url = "app://riftnet.example/";
  expect(call("load")).toBeNull();
  frame.url = "app://riftnet/";
  expect(call("decrypt", "anything")).toBeNull();
  expect(call("load")).toEqual(session);
});

it.each(["basic_text", "unknown", "unavailable"])("fails closed for %s", (backend) => {
  const { storage, file, call } = setup();
  storage.getSelectedStorageBackend.mockReturnValue(backend);
  storage.isEncryptionAvailable.mockReturnValue(backend !== "unavailable");
  call("save", session);
  expect(storage.encryptString).not.toHaveBeenCalled();
  expect(existsSync(file)).toBe(false);
});

it("discards the previous token if the replacement cannot be written", () => {
  const { file, call } = setup();
  call("save", session);
  mkdirSync(file + ".tmp");
  expect(call("save", { ...session, refresh_token: "new" })).toBeNull();
  expect(existsSync(file)).toBe(false);
  expect(call("load")).toBeNull();
});

it("rejects malformed or oversized session data before encryption", () => {
  const { storage, call } = setup();
  call("save", { ...session, access_token: "x".repeat(9000) });
  expect(storage.encryptString).not.toHaveBeenCalled();
});
