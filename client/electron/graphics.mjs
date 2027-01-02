import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { app } from "electron";

import { loadNative } from "./native.mjs";

const CHOICES = ["fast", "saver", "automatic"];
const file = () => path.join(app.getPath("userData"), "graphics.json");

function saved() {
  try {
    const { card } = JSON.parse(readFileSync(file(), "utf8"));
    return CHOICES.includes(card) ? card : "fast";
  } catch {
    return "fast";
  }
}

export function applyGraphicsPreference() {
  const card = saved();
  if (card === "saver") app.commandLine.appendSwitch("force_low_power_gpu");
  if (card !== "fast") {
    // WARN: a relaunched app inherits this from "fast" and would keep encoding on the NVIDIA card.
    delete process.env.SHIM_MCCOMPAT;
    return;
  }
  app.commandLine.appendSwitch("force_high_performance_gpu");
  // WARN: without this NVIDIA's encoder refuses to start on two-card laptops, and Chromium encodes on the integrated card.
  process.env.SHIM_MCCOMPAT ??= "0x800000001";
}

export function graphicsCommands() {
  const atStart = saved();
  return {
    graphics_get: () => ({
      choice: saved(),
      atStart,
      cards: loadNative()?.graphicsCards?.() ?? [],
    }),
    graphics_set: ({ choice }) => {
      if (!CHOICES.includes(choice)) throw new Error("Unknown graphics card choice");
      writeFileSync(file(), JSON.stringify({ card: choice }));
      return null;
    },
    graphics_restart: () => {
      app.relaunch();
      app.quit();
      return null;
    },
  };
}
