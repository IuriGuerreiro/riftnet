import { afterEach, expect, it, vi } from "vitest";

import { useAudioSettings } from "./audioPreferences";
import type { Microphone } from "./callAudio";
import { startVoiceActivation } from "./micActivation";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it.each(["open", "push", "voice"] as const)("tracks transmitted speech in %s mode", (inputMode) => {
  vi.useFakeTimers();
  vi.stubGlobal("window", globalThis);
  let level = 0;
  const mic = {
    analyser: { fftSize: 512, getFloatTimeDomainData: (data: Float32Array) => data.fill(level) },
    gate: { gain: { setTargetAtTime: vi.fn() }, context: { currentTime: 0 } },
    track: { enabled: true },
    input: { muted: false },
    suppressor: "none",
  } as unknown as Microphone;
  const stop = startVoiceActivation(mic, () => ({ ...useAudioSettings.getState(), inputMode }));
  vi.advanceTimersByTime(50);
  expect(mic.lastSpeech).toBeUndefined();
  level = 0.1;
  mic.track.enabled = false;
  vi.advanceTimersByTime(50);
  expect(mic.lastSpeech).toBeUndefined();
  mic.track.enabled = true;
  vi.advanceTimersByTime(50);
  expect(mic.lastSpeech).toBeDefined();
  level = 0;
  vi.advanceTimersByTime(300);
  expect(mic.lastSpeech).toBeLessThan(performance.now() - 220);
  stop();
});
