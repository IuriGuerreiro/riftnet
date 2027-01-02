import { LoadWatch, Reframer } from "./deepFilterFraming";

interface DenoiseExports {
  memory: WebAssembly.Memory;
  denoise_new(limit: number): number;
  denoise_frame_length(state: number): number;
  denoise_buffer(state: number): number;
  denoise_process(state: number): number;
  denoise_set_atten_lim(state: number, limit: number): void;
  denoise_free(state: number): void;
}

interface Options {
  processorOptions: { module: WebAssembly.Module; limit: number };
}

declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(
  name: string,
  processor: new (options: Options) => AudioWorkletProcessor,
): void;

class DeepFilterProcessor extends AudioWorkletProcessor {
  private denoiser: DenoiseExports | null = null;
  private state = 0;
  private reframer: Reframer | null = null;
  private silence = new Float32Array(128);
  private readonly watch = new LoadWatch();
  private stopped = false;

  constructor(options: Options) {
    super();
    this.port.onmessage = (event: MessageEvent<unknown>) => {
      if (typeof event.data === "number")
        this.denoiser?.denoise_set_atten_lim(this.state, event.data);
      else if (event.data === "stop") this.release();
    };
    try {
      const { module, limit } = options.processorOptions;
      const denoiser = new WebAssembly.Instance(module, {}).exports as unknown as DenoiseExports;
      const state = denoiser.denoise_new(limit);
      if (!state) throw new Error("DeepFilterNet did not load");
      this.denoiser = denoiser;
      this.state = state;
      this.reframer = new Reframer(denoiser.denoise_frame_length(state));
      this.port.postMessage("ready");
    } catch {
      this.fail();
    }
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]) {
    const output = outputs[0]?.[0];
    const { denoiser, reframer, state } = this;
    if (this.stopped || !denoiser || !reframer) return false;
    if (!output) return true;
    if (this.silence.length !== output.length) this.silence = new Float32Array(output.length);
    const input = inputs[0]?.[0] ?? this.silence;
    const started = Date.now();
    try {
      reframer.process(input, output, (frame) => {
        new Float32Array(denoiser.memory.buffer, denoiser.denoise_buffer(state), frame.length).set(
          frame,
        );
        if (Number.isNaN(denoiser.denoise_process(state))) throw new Error("Frame failed");
        frame.set(
          new Float32Array(denoiser.memory.buffer, denoiser.denoise_buffer(state), frame.length),
        );
      });
    } catch {
      this.fail();
      return false;
    }
    if (this.watch.add(Date.now() - started, (input.length / sampleRate) * 1000))
      this.port.postMessage("overloaded");
    return true;
  }

  private fail() {
    this.release();
    this.port.postMessage("failed");
  }

  private release() {
    if (this.denoiser && this.state) this.denoiser.denoise_free(this.state);
    this.denoiser = null;
    this.state = 0;
    this.stopped = true;
  }
}

registerProcessor("deep-filter", DeepFilterProcessor);
