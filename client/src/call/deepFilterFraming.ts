export class Reframer {
  private readonly input: Float32Array;
  private readonly output: Float32Array;
  private inputLength = 0;
  private outputLength: number;

  constructor(
    readonly hop: number,
    quantum = 128,
  ) {
    this.input = new Float32Array(hop + quantum);
    this.output = new Float32Array(2 * hop + 2 * quantum);
    // INVARIANT: one hop of leading silence covers the worst gap between 128-sample quanta and 480-sample frames.
    this.outputLength = hop;
  }

  get latency() {
    return this.hop;
  }

  process(source: Float32Array, target: Float32Array, clean: (frame: Float32Array) => void) {
    this.input.set(source, this.inputLength);
    this.inputLength += source.length;
    let frames = 0;
    while (this.inputLength >= this.hop) {
      const frame = this.input.subarray(0, this.hop);
      clean(frame);
      this.output.set(frame, this.outputLength);
      this.outputLength += this.hop;
      this.input.copyWithin(0, this.hop, this.inputLength);
      this.inputLength -= this.hop;
      frames++;
    }
    const ready = Math.min(target.length, this.outputLength);
    target.set(this.output.subarray(0, ready));
    target.fill(0, ready);
    this.output.copyWithin(0, ready, this.outputLength);
    this.outputLength -= ready;
    return { frames, underrun: ready < target.length };
  }
}

export class LoadWatch {
  private busy = 0;
  private audio = 0;
  private strikes = 0;
  private reported = false;

  constructor(
    private readonly windowMs = 3000,
    private readonly limit = 0.7,
    private readonly needed = 2,
  ) {}

  add(busyMs: number, audioMs: number) {
    this.busy += busyMs;
    this.audio += audioMs;
    if (this.audio < this.windowMs) return false;
    this.strikes = this.busy / this.audio > this.limit ? this.strikes + 1 : 0;
    this.busy = this.audio = 0;
    if (this.reported || this.strikes < this.needed) return false;
    this.reported = true;
    return true;
  }
}
