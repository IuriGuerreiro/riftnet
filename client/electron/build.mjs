import { copyFileSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";

import { build } from "esbuild";

const here = import.meta.dirname;
const out = path.join(here, "..", "electron-dist");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

await build({
  entryPoints: [path.join(here, "main.mjs")],
  outfile: path.join(out, "main.mjs"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  external: ["electron"],
  banner: {
    js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);',
  },
  logLevel: "warning",
});
copyFileSync(path.join(here, "preload.cjs"), path.join(out, "preload.cjs"));
console.log(`electron main -> ${out}`);
