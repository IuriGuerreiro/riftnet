import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";

const target = "wasm32-unknown-unknown";
const targetDir = process.env.CARGO_TARGET_DIR
  ? path.resolve(process.env.CARGO_TARGET_DIR)
  : path.join(import.meta.dirname, "target");
execFileSync("cargo", ["build", "--release", "--locked", "--target", target], {
  cwd: import.meta.dirname,
  stdio: "inherit",
  env: { ...process.env, CARGO_TARGET_DIR: targetDir },
});
const wasm = readFileSync(path.join(targetDir, target, "release", "riftnet_denoise.wasm"));
const out = path.join(import.meta.dirname, "..", "src", "call", "deepFilter.wasm.gz");
writeFileSync(out, gzipSync(wasm, { level: 9 }));
console.log(`denoiser -> ${out}`);
