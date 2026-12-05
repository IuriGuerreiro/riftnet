import { createRequire } from "node:module";
import path from "node:path";

import { app } from "electron";

let cached;

export function loadNative() {
  if (cached !== undefined) return cached;
  const file = app.isPackaged
    ? path.join(process.resourcesPath, "app.asar.unpacked", "native", "riftnet-native.node")
    : path.join(import.meta.dirname, "..", "native", "riftnet-native.node");
  try {
    cached = createRequire(import.meta.url)(file);
  } catch (e) {
    console.warn("native addon unavailable", e);
    cached = null;
  }
  return cached;
}
