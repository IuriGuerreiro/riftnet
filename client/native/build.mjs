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
const out = path.join(import.meta.dirname, "riftnet-native.node");
copyFileSync(path.join(root, "target", release ? "release" : "debug", lib), out);
console.log(`native addon -> ${out}`);
