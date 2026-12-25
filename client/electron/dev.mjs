import { spawn } from "node:child_process";
import path from "node:path";

import electron from "electron";
import { createServer } from "vite";

import { adHocSignMacApp, electronAppBundle } from "./sign-mac.mjs";

const root = path.join(import.meta.dirname, "..");
if (process.platform === "darwin") adHocSignMacApp(electronAppBundle(String(electron)));
const server = await createServer({ root });
await server.listen();
const url = server.resolvedUrls?.local[0] ?? "http://127.0.0.1:7104/";

const child = spawn(String(electron), [path.join(root, "electron", "main.mjs")], {
  stdio: "inherit",
  env: { ...process.env, ELECTRON_DEV_URL: url.replace(/\/$/, "") },
});

let closing = false;
async function shutdown(code) {
  if (closing) return;
  closing = true;
  if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
  await server.close();
  process.exit(code);
}

child.on("exit", (code, signal) => void shutdown(signal ? 1 : (code ?? 0)));
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(sig, () => void shutdown(130));
}
