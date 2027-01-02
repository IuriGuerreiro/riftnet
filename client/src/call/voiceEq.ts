import { z } from "zod";
import { create } from "zustand";
import { persist } from "zustand/middleware";

import { clamp } from "@/lib/utils";

export const eqBands = [
  { label: "Bass", frequency: 100, type: "lowshelf" },
  { label: "Low mid", frequency: 400, type: "peaking" },
  { label: "Mid", frequency: 1500, type: "peaking" },
  { label: "Presence", frequency: 4000, type: "peaking" },
  { label: "Treble", frequency: 10000, type: "highshelf" },
] as const satisfies readonly { label: string; frequency: number; type: BiquadFilterType }[];

export const EQ_LIMIT_DB = 12;
export type EqGains = number[];
export const flatEq: readonly number[] = eqBands.map(() => 0);

function without(people: Record<string, EqGains>, key: string) {
  return Object.fromEntries(Object.entries(people).filter(([id]) => id !== key));
}

const clampDb = (value: number) =>
  Number.isFinite(value) ? clamp(Math.round(value), -EQ_LIMIT_DB, EQ_LIMIT_DB) : 0;

export function normalizeEq(gains: readonly number[] | undefined): EqGains {
  return eqBands.map((_, index) => clampDb(gains?.[index] ?? 0));
}

export function isFlatEq(gains: readonly number[] | undefined) {
  return normalizeEq(gains).every((gain) => gain === 0);
}

const savedSchema = z.object({
  people: z
    .record(z.string(), z.array(z.number()))
    .catch({})
    .transform((people) =>
      Object.fromEntries(
        Object.entries(people)
          .map(([id, gains]) => [id, normalizeEq(gains)] as const)
          .filter(([, gains]) => !isFlatEq(gains)),
      ),
    ),
});

export function restoreVoiceEq(saved: unknown): { people: Record<string, EqGains> } {
  return savedSchema.parse(saved ?? {});
}

interface VoiceEqState {
  people: Record<string, EqGains>;
  setBand: (id: bigint, band: number, gain: number) => void;
  reset: (id: bigint) => void;
}

export const useVoiceEq = create<VoiceEqState>()(
  persist(
    (set) => ({
      people: {},
      setBand: (id, band, gain) =>
        set(({ people }) => {
          const key = id.toString();
          const next = normalizeEq(people[key]);
          if (band < 0 || band >= next.length) return {};
          next[band] = clampDb(gain);
          const rest = without(people, key);
          return { people: isFlatEq(next) ? rest : { ...rest, [key]: next } };
        }),
      reset: (id) => set(({ people }) => ({ people: without(people, id.toString()) })),
    }),
    {
      name: "voice-eq",
      partialize: ({ people }) => ({ people }),
      merge: (saved, current) => ({ ...current, ...restoreVoiceEq(saved) }),
    },
  ),
);

export function voiceEqFor(people: Record<string, EqGains>, userId?: bigint): EqGains {
  return normalizeEq(userId === undefined ? undefined : people[userId.toString()]);
}

export class VoiceEq {
  readonly input: AudioNode;
  readonly output: AudioNode;
  private readonly filters: BiquadFilterNode[];

  constructor(context: BaseAudioContext, gains: readonly number[] = flatEq) {
    this.filters = eqBands.map(({ frequency, type }) => {
      const filter = context.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = frequency;
      if (type === "peaking") filter.Q.value = 1;
      return filter;
    });
    for (let index = 1; index < this.filters.length; index++)
      this.filters[index - 1]?.connect(this.filters[index] as AudioNode);
    this.input = this.filters[0] as AudioNode;
    this.output = this.filters.at(-1) as AudioNode;
    this.apply(gains, true);
  }

  apply(gains: readonly number[], immediate = false) {
    const values = normalizeEq(gains);
    for (const [index, filter] of this.filters.entries()) {
      const value = values[index] ?? 0;
      if (immediate) {
        filter.gain.value = value;
        continue;
      }
      const now = filter.context.currentTime;
      filter.gain.cancelScheduledValues(now);
      filter.gain.setTargetAtTime(value, now, 0.02);
    }
  }
}
