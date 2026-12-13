import type { AudioPreferences } from "./audioPreferences";

export type SuppressionChoice = AudioPreferences["suppression"];
export type ActiveSuppressor = "deep" | "rnnoise" | "browser" | "gate" | "none";

const chains: Record<SuppressionChoice, readonly ActiveSuppressor[]> = {
  deep: ["deep", "rnnoise", "gate"],
  enhanced: ["rnnoise", "gate"],
  standard: ["browser"],
  off: ["none"],
};

export function suppressorChain(choice: SuppressionChoice) {
  return chains[choice];
}

export function needsWorklet(choice: SuppressionChoice) {
  const first = chains[choice][0];
  return first === "deep" || first === "rnnoise";
}

export function attenuationLimit(strength: number) {
  if (strength >= 100) return 100;
  return 6 + (Math.max(0, strength) * 34) / 100;
}

export function gated(inputMode: AudioPreferences["inputMode"], suppressor: ActiveSuppressor) {
  return inputMode === "voice" || (inputMode === "open" && suppressor === "gate");
}

export const suppressorNames: Record<ActiveSuppressor, string> = {
  deep: "DeepFilterNet",
  rnnoise: "RNNoise",
  browser: "Standard",
  gate: "Noise gate",
  none: "Off",
};

export function suppressionNotice(choice: SuppressionChoice, active: ActiveSuppressor) {
  if (chains[choice][0] === active) return "";
  if (active === "rnnoise") return "DeepFilterNet is unavailable. Using RNNoise.";
  if (active === "gate") return "Noise suppression is unavailable. Using a noise gate.";
  return "Noise suppression is unavailable.";
}
