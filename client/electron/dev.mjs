import { spawn } from "node:child_process";
import path from "node:path";

import electron from "electron";
import { createServer } from "vite";

const root = path.join(import.meta.dirname, "..");
const server = await createServer({ root });
await server.listen();
const url = server.resolvedUrls?.local[0] ?? "http://127.0.0.1:7104/";

const child = spawn(String(electron), [path.join(root, "electron", "main.mjs")], {
  stdio: "inherit",
  env: { ...process.env, ELECTRON_DEV_URL: url.replace(/\/$/, "") },
});
child.on("exit", async (code) => {
  await server.close();
  process.exit(code ?? 0);
});
