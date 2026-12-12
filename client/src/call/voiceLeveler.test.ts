import { describe, expect, it } from "vitest";

import { fromDb, leveledVolume, levelerDefaults, toDb, VoiceLeveler } from "./voiceLeveler";

const callStorePollSeconds = 0.09;
const tick = callStorePollSeconds;
const pauseDb = -70;

const talk = (db: number) => (step: number) => (step % 6 === 5 ? pauseDb : db);

function run(
  leveler: VoiceLeveler,
  seconds: number,
  levelDb: (step: number) => number,
  manual = 1,
  crest = 4,
) {
  const gains: number[] = [];
  for (let step = 0; step < Math.round(seconds / tick); step++) {
    const rms = fromDb(levelDb(step));
    leveler.update(rms, rms * crest, tick, manual);
    gains.push(leveler.gainInDb());
  }
  return gains;
}

describe("VoiceLeveler", () => {
  it("starts neutral", () => {
    expect(new VoiceLeveler().gain()).toBe(1);
  });

  it("boosts a quiet speaker toward the target", () => {
    const leveler = new VoiceLeveler();
    run(leveler, 10, talk(-30));
    expect(leveler.gainInDb()).toBeCloseTo(8, 0);
  });

  it("cuts a loud speaker toward the target", () => {
    const leveler = new VoiceLeveler();
    run(leveler, 10, talk(-14), 1, 1.5);
    expect(leveler.gainInDb()).toBeCloseTo(-8, 0);
  });

  it("caps boost and cut", () => {
    const quiet = new VoiceLeveler();
    run(quiet, 20, talk(-45), 1, 2);
    expect(quiet.gainInDb()).toBeCloseTo(levelerDefaults.maxBoostDb, 5);
    const loud = new VoiceLeveler();
    run(loud, 20, talk(-3), 1, 1);
    expect(loud.gainInDb()).toBeCloseTo(-levelerDefaults.maxCutDb, 5);
  });

  it("changes gain no faster than the slew limits", () => {
    const leveler = new VoiceLeveler();
    const gains = [0, ...run(leveler, 5, talk(-40), 1, 2)];
    const steps = gains.slice(1).map((gain, index) => gain - (gains[index] ?? 0));
    expect(Math.max(...steps)).toBeLessThanOrEqual(levelerDefaults.boostDbPerSecond * tick + 1e-9);
  });

  it("holds gain through silence and ignores background noise", () => {
    const leveler = new VoiceLeveler();
    run(leveler, 8, talk(-32));
    const held = leveler.gainInDb();
    run(leveler, 10, () => -75);
    expect(leveler.gainInDb()).toBe(held);
    run(leveler, 10, () => -120);
    expect(leveler.gainInDb()).toBe(held);
  });

  it("does not treat steady noise above the gate as speech", () => {
    const leveler = new VoiceLeveler();
    run(leveler, 20, () => -46);
    expect(Math.abs(leveler.gainInDb())).toBeLessThan(1);
  });

  it("does not pump on syllable-rate loudness swings", () => {
    const leveler = new VoiceLeveler();
    const syllables = [-24, -30, -34, pauseDb, -26, -28, pauseDb, -32];
    const speech = (step: number) => syllables[step % syllables.length] ?? pauseDb;
    run(leveler, 10, speech);
    const gains = run(leveler, 10, speech);
    expect(Math.max(...gains) - Math.min(...gains)).toBeLessThan(1.5);
  });

  it("never boosts peaks past the ceiling", () => {
    const leveler = new VoiceLeveler();
    run(leveler, 10, talk(-34), 1, 12);
    const peak = fromDb(-34) * 12;
    expect(peak * leveler.gain()).toBeLessThanOrEqual(levelerDefaults.peakCeiling + 1e-9);
    expect(leveler.gainInDb()).toBeGreaterThanOrEqual(0);
  });

  it("accounts for the listener's own boost when limiting", () => {
    const plain = new VoiceLeveler();
    const boosted = new VoiceLeveler();
    run(plain, 10, talk(-34), 1, 8);
    run(boosted, 10, talk(-34), 2, 8);
    expect(boosted.gainInDb()).toBeLessThan(plain.gainInDb());
    expect(fromDb(-34) * 8 * 2 * boosted.gain()).toBeLessThanOrEqual(
      Math.max(levelerDefaults.peakCeiling, fromDb(-34) * 8 * 2) + 1e-9,
    );
  });

  it("follows a sudden loud burst quickly enough to cut it", () => {
    const leveler = new VoiceLeveler();
    run(leveler, 8, talk(-22));
    run(leveler, 2, talk(-10), 1, 1.5);
    expect(leveler.gainInDb()).toBeLessThan(-8);
  });
});

describe("leveledVolume", () => {
  it("keeps mute, deafen and absent speakers silent", () => {
    const leveler = new VoiceLeveler();
    run(leveler, 10, talk(-40), 1, 2);
    expect(leveler.gain()).toBeGreaterThan(1);
    expect(leveledVolume(0, leveler, true)).toBe(0);
  });

  it("multiplies into the manual volume only when enabled", () => {
    const leveler = new VoiceLeveler();
    run(leveler, 10, talk(-30));
    expect(leveledVolume(1.5, leveler, false)).toBe(1.5);
    expect(leveledVolume(1.5, leveler, true)).toBeCloseTo(1.5 * leveler.gain(), 10);
  });
});

describe("toDb", () => {
  it("handles zero without -Infinity", () => {
    expect(toDb(0)).toBe(-120);
    expect(toDb(1)).toBe(0);
  });
});
