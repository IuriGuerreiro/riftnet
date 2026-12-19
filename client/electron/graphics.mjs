import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { app } from "electron";

const file = () => path.join(app.getPath("userData"), "graphics.json");

function dedicated() {
  try {
    return JSON.parse(readFileSync(file(), "utf8")).dedicated !== false;
  } catch {
    return true;
  }
}

// WARN: laptops with two graphics cards otherwise capture and encode on the integrated one.
export function applyGraphicsPreference() {
  if (!dedicated()) return;
  app.commandLine.appendSwitch("force_high_performance_gpu");
  // WARN: without this NVIDIA's encoder refuses to start on two-card laptops, and Chromium encodes on the integrated card.
  process.env.SHIM_MCCOMPAT ??= "0x800000001";
}

export function graphicsCommands() {
  const atStart = dedicated();
  return {
    graphics_get: () => ({ dedicated: dedicated(), atStart }),
    graphics_set: ({ dedicated: value }) => {
      writeFileSync(file(), JSON.stringify({ dedicated: value === true }));
      return null;
    },
    graphics_restart: () => {
      app.relaunch();
      app.quit();
      return null;
    },
  };
}
