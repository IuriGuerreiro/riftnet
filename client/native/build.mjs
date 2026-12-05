import { execFileSync } from "node:child_process";
import { copyFileSync } from "node:fs";
import path from "node:path";

const release = process.argv.includes("--release");
const root = path.join(import.meta.dirname, "..", "..");
execFileSync("cargo", ["build", "-p", "riftnet-native", ...(release ? ["--release"] : [])], {
  cwd: root,
  stdio: "inherit",
});
const lib = {
  linux: "libriftnet_native.so",
  win32: "riftnet_native.dll",
  darwin: "libriftnet_native.dylib",
}[process.platform];
if (!lib) throw new Error(`unsupported platform: ${process.platform}`);
const targetDir = process.env.CARGO_TARGET_DIR
  ? path.resolve(root, process.env.CARGO_TARGET_DIR)
  : path.join(root, "target");
const out = path.join(import.meta.dirname, "riftnet-native.node");
copyFileSync(path.join(targetDir, release ? "release" : "debug", lib), out);
console.log(`native addon -> ${out}`);
