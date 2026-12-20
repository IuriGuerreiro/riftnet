import type { AudioPreferences } from "./audioPreferences";
import { createDeepFilter, type SuppressorStage } from "./deepFilter";
import { type ActiveSuppressor, needsWorklet, suppressorChain } from "./suppression";
import { flatEq, VoiceEq } from "./voiceEq";

export interface Microphone {
  lastSpeech?: number;
  track: MediaStreamTrack;
  input: MediaStreamTrack;
  analyser: AnalyserNode | null;
  setVolume: (volume: number, smooth?: boolean) => void;
  gate: GainNode | null;
  suppressor: ActiveSuppressor;
  onSuppressorChange: (() => void) | null;
  setStrength: (strength: number) => void;
  close: () => void;
}

function stop(stream: MediaStream) {
  for (const track of stream.getTracks()) track.stop();
}

export async function captureMicrophone(
  prefs: AudioPreferences,
  allowDefault = false,
  preview = false,
): Promise<Microphone> {
  const chain = suppressorChain(prefs.suppression);
  const worklet = needsWorklet(prefs.suppression);
  const constraints: MediaTrackConstraints = {
    echoCancellation: prefs.echoCancellation,
    autoGainControl: prefs.autoGainControl,
    noiseSuppression: prefs.suppression === "standard",
    channelCount: { ideal: 1 },
  };
  function open(deviceId: string) {
    return navigator.mediaDevices.getUserMedia({
      audio: { ...constraints, ...(deviceId && { deviceId: { exact: deviceId } }) },
    });
  }
  const raw = await open(prefs.inputId).catch((error: unknown) => {
    if (
      allowDefault &&
      prefs.inputId &&
      error instanceof DOMException &&
      ["NotFoundError", "OverconstrainedError"].includes(error.name)
    )
      return open("");
    throw error;
  });
  const input = raw.getAudioTracks()[0];
  if (!input) {
    stop(raw);
    throw new Error("No microphone found");
  }
  let context: AudioContext | undefined;
  try {
    context = new AudioContext(worklet ? { sampleRate: 48000 } : {});
    if (context.state === "suspended") {
      const audioContext = context;
      await new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(() => reject(new Error("Audio is suspended")), 750);
        void audioContext
          .resume()
          .then(resolve, reject)
          .finally(() => window.clearTimeout(timer));
      });
    }
    const audioContext = context;
    const source = context.createMediaStreamSource(raw);
    const gain = context.createGain();
    gain.gain.value = prefs.inputVolume / 100;
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    const output = context.createMediaStreamDestination();
    output.channelCount = 1;
    const gate = context.createGain();
    gate.gain.value = Number(preview || prefs.inputMode !== "voice");
    gain.connect(analyser).connect(gate).connect(output);
    const track = output.stream.getAudioTracks()[0];
    if (!track) throw new Error("Could not create the microphone stream");
    let stage: SuppressorStage | null = null;
    let strength = prefs.suppressionStrength;
    let closed = false;
    let switching = false;
    const mic: Microphone = {
      input,
      track,
      analyser,
      setVolume: (volume, smooth) => {
        if (smooth) gain.gain.setTargetAtTime(volume / 100, gain.context.currentTime, 0.015);
        else gain.gain.value = volume / 100;
      },
      gate,
      suppressor: chain[0] ?? "none",
      onSuppressorChange: null,
      setStrength: (value) => {
        strength = value;
        stage?.setStrength(value);
      },
      close: () => {
        closed = true;
        stop(raw);
        stop(output.stream);
        stage?.destroy();
        void audioContext.close();
      },
    };
    const settle = async (from: number): Promise<void> => {
      switching = true;
      for (const [index, kind] of chain.entries()) {
        if (index < from) continue;
        const started = await startSuppressor(kind, audioContext, strength, () => {
          if (!closed && !switching && mic.suppressor === kind) void settle(index + 1);
        }).then(
          (stage) => ({ stage }),
          () => null,
        );
        if (!started) continue;
        const next = started.stage;
        if (closed) {
          next?.destroy();
          return;
        }
        if (kind === "gate")
          await input.applyConstraints({ noiseSuppression: true }).catch(() => {});
        source.disconnect();
        stage?.destroy();
        stage = next;
        if (next) source.connect(next.node).connect(gain);
        else source.connect(gain);
        const changed = mic.suppressor !== kind;
        mic.suppressor = kind;
        switching = false;
        if (changed) mic.onSuppressorChange?.();
        return;
      }
      switching = false;
    };
    await settle(0);
    return mic;
  } catch {
    if (context) void context.close().catch(() => {});
    if (worklet) await input.applyConstraints({ noiseSuppression: true }).catch(() => {});
    return {
      track: input,
      input,
      analyser: null,
      setVolume: () => {},
      gate: null,
      suppressor: worklet || prefs.suppression === "standard" ? "browser" : "none",
      onSuppressorChange: null,
      setStrength: () => {},
      close: () => stop(raw),
    };
  }
}

async function startSuppressor(
  kind: ActiveSuppressor,
  context: AudioContext,
  strength: number,
  onTrouble: () => void,
): Promise<SuppressorStage | null> {
  if (kind === "deep") return createDeepFilter(context, strength, onTrouble);
  if (kind === "rnnoise") return createRnnoise(context, onTrouble);
  return null;
}

async function createRnnoise(context: AudioContext, onTrouble: () => void) {
  const [
    { RnnoiseWorkletNode, loadRnnoise },
    { default: worklet },
    { default: wasm },
    { default: simd },
  ] = await Promise.all([
    import("@sapphi-red/web-noise-suppressor"),
    import("@sapphi-red/web-noise-suppressor/rnnoiseWorklet.js?url"),
    import("@sapphi-red/web-noise-suppressor/rnnoise.wasm?url"),
    import("@sapphi-red/web-noise-suppressor/rnnoise_simd.wasm?url"),
  ]);
  const [wasmBinary] = await Promise.all([
    loadRnnoise({ url: wasm, simdUrl: simd }),
    context.audioWorklet.addModule(worklet),
  ]);
  const node = new RnnoiseWorkletNode(context, { wasmBinary, maxChannels: 1 });
  node.onprocessorerror = onTrouble;
  return {
    node,
    setStrength: () => {},
    destroy: () => {
      node.onprocessorerror = null;
      node.destroy();
      node.disconnect();
    },
  };
}

export interface OutputElement extends HTMLAudioElement {
  setSinkId(id: string): Promise<void>;
}

export function canSelectOutput(audio: HTMLAudioElement): audio is OutputElement {
  return "setSinkId" in audio && typeof audio.setSinkId === "function";
}

export async function routeOutput(audio: HTMLAudioElement, device: string) {
  if (!canSelectOutput(audio)) return;
  try {
    await audio.setSinkId(device);
  } catch (error) {
    await audio.setSinkId("");
    throw error;
  }
}

export class CallPlayback {
  private readonly audio = new Audio();
  private readonly sourceAudio = new Audio();
  private context: AudioContext | null = null;
  private gain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private eq: VoiceEq | null = null;
  private eqGains: readonly number[] = flatEq;
  private readonly samples = new Float32Array(1024);
  private volume = 1;
  private outputId = "";

  constructor() {
    this.audio.autoplay = true;
    this.sourceAudio.autoplay = true;
  }

  attach(track: MediaStreamTrack) {
    this.close();
    const stream = new MediaStream([track]);
    this.sourceAudio.srcObject = stream;
    try {
      const context = new AudioContext();
      this.context = context;
      const source = context.createMediaStreamSource(stream);
      const analyser = context.createAnalyser();
      analyser.fftSize = this.samples.length;
      const gain = context.createGain();
      gain.gain.value = this.volume;
      const limiter = context.createDynamicsCompressor();
      limiter.threshold.value = -3;
      limiter.knee.value = 0;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.003;
      const output = context.createMediaStreamDestination();
      // INVARIANT: EQ follows the analyser so voice balancing measures the unshaped voice.
      const eq = new VoiceEq(context, this.eqGains);
      this.eq = eq;
      source.connect(analyser).connect(eq.input);
      eq.output.connect(gain).connect(limiter).connect(output);
      void context
        .resume()
        .then(() => {
          if (this.context !== context || context.state !== "running") return;
          // INVARIANT: Chromium needs the original stream in a playing element to decode it.
          this.sourceAudio.volume = 0;
          this.gain = gain;
          this.analyser = analyser;
          this.audio.srcObject = output.stream;
          this.applyVolume();
          void this.audio.play().catch(() => {});
        })
        .catch(() => {});
    } catch {
      this.closeGraph();
    }
    this.applyVolume();
    void this.sourceAudio.play().catch(() => {});
  }

  levels() {
    if (!this.analyser) return { rms: 0, peak: 0 };
    this.analyser.getFloatTimeDomainData(this.samples);
    let sum = 0;
    let peak = 0;
    for (const value of this.samples) {
      sum += value * value;
      peak = Math.max(peak, Math.abs(value));
    }
    return { rms: Math.sqrt(sum / this.samples.length), peak };
  }

  configure(volume: number, outputId: string) {
    if (this.volume !== volume) {
      this.volume = volume;
      this.applyVolume();
    }
    if (this.outputId !== outputId) {
      this.outputId = outputId;
      for (const audio of [this.sourceAudio, this.audio])
        void routeOutput(audio, outputId).catch(() => {});
    }
  }

  setEq(gains: readonly number[]) {
    if (gains.length === this.eqGains.length && gains.every((gain, i) => gain === this.eqGains[i]))
      return;
    this.eqGains = [...gains];
    this.eq?.apply(this.eqGains);
  }

  private applyVolume() {
    if (this.gain) {
      const now = this.gain.context.currentTime;
      this.gain.gain.cancelScheduledValues(now);
      this.gain.gain.setTargetAtTime(this.volume, now, 0.015);
    }
    this.sourceAudio.volume = this.gain ? 0 : Math.min(1, this.volume);
  }

  private closeGraph() {
    if (this.context) void this.context.close().catch(() => {});
    this.context = this.gain = this.analyser = null;
    this.eq = null;
  }

  close() {
    this.closeGraph();
    this.audio.srcObject = null;
    this.sourceAudio.srcObject = null;
  }
}
