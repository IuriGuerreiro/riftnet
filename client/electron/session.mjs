import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";

const linuxBackends = new Set(["gnome_libsecret", "kwallet", "kwallet5", "kwallet6"]);

function validSession(value) {
  const token = (s) => typeof s === "string" && s.length > 0 && s.length <= 8192;
  return (
    value &&
    Object.keys(value).length === 4 &&
    token(value.access_token) &&
    token(value.refresh_token) &&
    Number.isSafeInteger(value.access_expires_at) &&
    typeof value.user?.id === "string" &&
    (value.user.username === null || typeof value.user.username === "string") &&
    JSON.stringify(value).length <= 32768
  );
}

// INVARIANT: Synchronous operations keep reload and quit ordered after rotation and logout.
export function sessionHandler(contents, file, storage, platform = process.platform) {
  let disabled = false;
  const temp = file + ".tmp";
  function discard() {
    try {
      rmSync(file, { force: true });
    } catch {
      writeFileSync(file, "", { mode: 0o600 });
    }
  }

  return (event, op, value) => {
    event.returnValue = handle(event, op, value) ?? null;
  };

  function handle(event, op, value) {
    const frame = event.senderFrame;
    if (
      !frame ||
      event.sender !== contents ||
      frame !== contents.mainFrame ||
      !frame.url.startsWith("app://riftnet/")
    )
      return;
    if (op !== "load" && op !== "save") return;

    try {
      if (op === "save" && value === null) {
        discard();
        return;
      }
      if (
        disabled ||
        !storage.isEncryptionAvailable() ||
        (platform === "linux" && !linuxBackends.has(storage.getSelectedStorageBackend()))
      ) {
        discard();
        return;
      }
      if (op === "load") {
        let encrypted;
        try {
          encrypted = readFileSync(file);
        } catch (error) {
          if (error.code === "ENOENT") return;
          throw error;
        }
        const session = JSON.parse(storage.decryptString(encrypted));
        if (!validSession(session)) throw new Error("Invalid session");
        return session;
      }
      if (!validSession(value)) throw new Error("Invalid session");
      const encrypted = storage.encryptString(JSON.stringify(value));
      writeFileSync(temp, encrypted, { mode: 0o600, flush: true });
      renameSync(temp, file);
      return true;
    } catch {
      // SAFETY: Never restore a previous refresh token after a failed rotation.
      disabled = true;
      try {
        discard();
      } catch {
        console.warn("Could not remove the encrypted session");
      }
      try {
        rmSync(temp, { force: true });
      } catch {
        console.warn("Could not remove the encrypted temporary file");
      }
    }
  }
}
