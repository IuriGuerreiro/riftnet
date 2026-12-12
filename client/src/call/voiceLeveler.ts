export interface LevelerOptions {
  targetDb: number;
  maxBoostDb: number;
  maxCutDb: number;
  gateDb: number;
  noiseMarginDb: number;
  noiseRiseDbPerSecond: number;
  noiseFallSeconds: number;
  louderSeconds: number;
  quieterSeconds: number;
  boostDbPerSecond: number;
  cutDbPerSecond: number;
  peakCeiling: number;
  peakHoldSeconds: number;
}

export const levelerDefaults: LevelerOptions = {
  targetDb: -22,
  maxBoostDb: 12,
  maxCutDb: 12,
  gateDb: -50,
  noiseMarginDb: 9,
  noiseRiseDbPerSecond: 1,
  noiseFallSeconds: 0.3,
  louderSeconds: 0.4,
  quieterSeconds: 2.5,
  boostDbPerSecond: 3,
  cutDbPerSecond: 8,
  peakCeiling: 0.66,
  peakHoldSeconds: 1.5,
};

const silentDb = -120;
const maxStepSeconds = 0.5;

export function toDb(linear: number) {
  return linear > 0 ? Math.max(silentDb, 20 * Math.log10(linear)) : silentDb;
}

export function fromDb(db: number) {
  return 10 ** (db / 20);
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function smoothing(seconds: number, timeConstant: number) {
  return 1 - Math.exp(-seconds / timeConstant);
}

export class VoiceLeveler {
  private readonly options: LevelerOptions;
  private gainDb = 0;
  private speechDb: number | null = null;
  private noiseDb: number | null = null;
  private heldPeak = 0;

  constructor(options: Partial<LevelerOptions> = {}) {
    this.options = { ...levelerDefaults, ...options };
  }

  // INVARIANT: rms/peak are pre-gain, so the leveler never reacts to its own output.
  update(rms: number, peak: number, seconds: number, manual: number) {
    const o = this.options;
    const step = clamp(seconds, 0, maxStepSeconds);
    const levelDb = toDb(rms);

    let noiseDb = this.noiseDb ?? levelDb;
    if (levelDb < noiseDb) noiseDb += (levelDb - noiseDb) * smoothing(step, o.noiseFallSeconds);
    else noiseDb = Math.min(levelDb, noiseDb + o.noiseRiseDbPerSecond * step);
    this.noiseDb = noiseDb;
    this.heldPeak = Math.max(peak, this.heldPeak * Math.exp(-step / o.peakHoldSeconds));

    const speech = levelDb >= o.gateDb && levelDb >= noiseDb + o.noiseMarginDb;
    if (speech) {
      const previous = this.speechDb ?? levelDb;
      const timeConstant = levelDb > previous ? o.louderSeconds : o.quieterSeconds;
      const speechDb = previous + (levelDb - previous) * smoothing(step, timeConstant);
      this.speechDb = speechDb;
      const desiredDb = clamp(o.targetDb - speechDb, -o.maxCutDb, o.maxBoostDb);
      const rate = desiredDb > this.gainDb ? o.boostDbPerSecond : o.cutDbPerSecond;
      this.gainDb += clamp(desiredDb - this.gainDb, -rate * step, rate * step);
    }
    this.gainDb = Math.min(this.gainDb, this.boostCeilingDb(manual));
    return speech;
  }

  gain() {
    return fromDb(this.gainDb);
  }

  gainInDb() {
    return this.gainDb;
  }

  private boostCeilingDb(manual: number) {
    if (this.heldPeak <= 0 || manual <= 0) return this.options.maxBoostDb;
    return Math.max(0, toDb(this.options.peakCeiling / (this.heldPeak * manual)));
  }
}

export function leveledVolume(manual: number, leveler: VoiceLeveler, enabled: boolean) {
  if (manual <= 0) return 0;
  return enabled ? manual * leveler.gain() : manual;
}
