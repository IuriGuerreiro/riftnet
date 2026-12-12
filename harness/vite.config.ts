import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const client = "/mnt/permanent/worktrees/Discord2.0/t3-7403f8b8-302e1e73b90ec9cf/client";
const out = path.resolve(import.meta.dirname, "../out");

// Lets the page hand recorded audio and measurements back to disk.
function save(): Plugin {
  return {
    name: "harness-save",
    configureServer(server) {
      server.middlewares.use("/__save", (req, res) => {
        const name = path.basename(decodeURIComponent(req.url ?? "").replace(/^\//, ""));
        const chunks: Buffer[] = [];
        req.on("data", (chunk: Buffer) => chunks.push(chunk));
        req.on("end", () => {
          mkdirSync(out, { recursive: true });
          writeFileSync(path.join(out, name), Buffer.concat(chunks));
          res.end("ok");
        });
      });
    },
  };
}

export default defineConfig({
  root: import.meta.dirname,
  plugins: [react(), tailwindcss(), save()],
  resolve: { alias: { "@": path.join(client, "src") } },
  server: { host: "127.0.0.1", port: 7461, strictPort: true, fs: { allow: [path.dirname(client), import.meta.dirname] } },
});
