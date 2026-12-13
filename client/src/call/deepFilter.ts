import moduleUrl from "./deepFilter.wasm.gz?url";
import workletUrl from "./deepFilterWorklet.ts?worker&url";
import { attenuationLimit } from "./suppression";

export interface SuppressorStage {
  node: AudioNode;
  setStrength: (strength: number) => void;
  destroy: () => void;
}

let compiled: Promise<WebAssembly.Module> | null = null;

async function gunzip(bytes: Uint8Array<ArrayBuffer>) {
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes;
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function loadModule() {
  compiled ??= (async () => {
    const response = await fetch(moduleUrl);
    if (!response.ok) throw new Error("Could not download DeepFilterNet");
    return WebAssembly.compile(await gunzip(new Uint8Array(await response.arrayBuffer())));
  })().catch((error: unknown) => {
    compiled = null;
    throw error;
  });
  return compiled;
}

export function preloadDeepFilter() {
  void loadModule().catch(() => {});
}

export async function createDeepFilter(
  context: AudioContext,
  strength: number,
  onTrouble: () => void,
  timeoutMs = 15000,
): Promise<SuppressorStage> {
  const [module] = await Promise.all([loadModule(), context.audioWorklet.addModule(workletUrl)]);
  const node = new AudioWorkletNode(context, "deep-filter", {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    outputChannelCount: [1],
    channelCount: 1,
    channelCountMode: "explicit",
    processorOptions: { module, limit: attenuationLimit(strength) },
  });
  const destroy = () => {
    node.port.onmessage = null;
    node.onprocessorerror = null;
    node.port.postMessage("stop");
    node.disconnect();
  };
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(
        () => reject(new Error("DeepFilterNet is too slow")),
        timeoutMs,
      );
      node.port.onmessage = (event: MessageEvent<unknown>) => {
        window.clearTimeout(timer);
        if (event.data === "ready") resolve();
        else reject(new Error("DeepFilterNet failed to start"));
      };
      node.onprocessorerror = () => {
        window.clearTimeout(timer);
        reject(new Error("DeepFilterNet failed to start"));
      };
    });
  } catch (error) {
    destroy();
    throw error;
  }
  node.port.onmessage = (event: MessageEvent<unknown>) => {
    if (event.data === "failed" || event.data === "overloaded") onTrouble();
  };
  node.onprocessorerror = onTrouble;
  return {
    node,
    setStrength: (value) => node.port.postMessage(attenuationLimit(value)),
    destroy,
  };
}
