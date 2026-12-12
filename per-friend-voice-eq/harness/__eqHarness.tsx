// WARN: throwaway evidence harness, not part of the PR.
import "./index.css";

import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

import { CallPlayback } from "./call/callAudio";
import { CallMixer } from "./call/CallMixer";
import { eqBands, useVoiceEq, voiceEqFor } from "./call/voiceEq";
import { useProfiles } from "./stores/profiles";

const A = 900000000000000001n;
const B = 900000000000000002n;
useProfiles.getState().put([
  { id: A.toString(), username: "test_friend_a", displayName: "Test Friend A" },
  { id: B.toString(), username: "test_friend_b", displayName: "Test Friend B" },
] as never);

const tones = eqBands.map((b) => b.frequency);
interface Rig { playback: CallPlayback; analyser: AnalyserNode; ctx: AudioContext; out: MediaStream }
const rigs = new Map<bigint, Rig>();

function toneTrack() {
  const ctx = new AudioContext({ sampleRate: 48000 });
  const dest = ctx.createMediaStreamDestination();
  for (const f of tones) {
    const o = ctx.createOscillator();
    o.frequency.value = f;
    const g = ctx.createGain();
    g.gain.value = 0.03;
    o.connect(g).connect(dest);
    o.start();
  }
  return dest.stream.getAudioTracks()[0]!;
}

async function start() {
  for (const id of [A, B]) {
    const playback = new CallPlayback();
    playback.attach(toneTrack());
    rigs.set(id, { playback } as Rig);
  }
  sync();
  await new Promise((r) => setTimeout(r, 800));
  for (const rig of rigs.values()) {
    // Tap the real CallPlayback output stream (post-EQ, post-gain, post-limiter).
    const out = (rig.playback as unknown as { audio: HTMLAudioElement }).audio.srcObject as MediaStream;
    const ctx = new AudioContext({ sampleRate: 48000 });
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 16384;
    analyser.smoothingTimeConstant = 0;
    ctx.createMediaStreamSource(out).connect(analyser);
    Object.assign(rig, { analyser, ctx, out });
  }
}

function sync() {
  const { people } = useVoiceEq.getState();
  for (const [id, rig] of rigs) rig.playback.setEq(voiceEqFor(people, id));
}
useVoiceEq.subscribe(sync);

function bandLevels(rig: Rig) {
  const data = new Float32Array(rig.analyser.frequencyBinCount);
  rig.analyser.getFloatFrequencyData(data);
  const hz = rig.ctx.sampleRate / rig.analyser.fftSize;
  return tones.map((f) => {
    const c = Math.round(f / hz);
    let peak = -Infinity;
    for (let i = c - 2; i <= c + 2; i++) peak = Math.max(peak, data[i] ?? -Infinity);
    return peak;
  });
}

async function measure(frames = 20) {
  const result: Record<string, number[]> = {};
  for (const [id, rig] of rigs) {
    const sums = tones.map(() => 0);
    for (let n = 0; n < frames; n++) {
      bandLevels(rig).forEach((v, i) => (sums[i]! += v / frames));
      await new Promise((r) => setTimeout(r, 50));
    }
    result[id === A ? "A" : "B"] = sums.map((v) => Math.round(v * 10) / 10);
  }
  return { tonesHz: tones, eqState: useVoiceEq.getState().people, levelsDbfs: result };
}

async function record(id: bigint, ms = 2000) {
  const rig = rigs.get(id)!;
  const rec = new MediaRecorder(rig.out, { mimeType: "audio/webm;codecs=opus", audioBitsPerSecond: 96000 });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => chunks.push(e.data);
  const done = new Promise((r) => (rec.onstop = r));
  rec.start();
  await new Promise((r) => setTimeout(r, ms));
  rec.stop();
  await done;
  const buf = new Uint8Array(await new Blob(chunks).arrayBuffer());
  let s = "";
  for (const b of buf) s += String.fromCharCode(b);
  return btoa(s);
}
Object.assign(window, { eqHarness: { start, measure, record, A, B } });

function Meter() {
  const [levels, setLevels] = useState<Record<string, number[]>>({});
  useEffect(() => {
    const t = setInterval(() => {
      const next: Record<string, number[]> = {};
      for (const [id, rig] of rigs) if (rig.analyser) next[id === A ? "Test Friend A" : "Test Friend B"] = bandLevels(rig);
      setLevels(next);
    }, 100);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="fixed top-2 left-2 z-[100] w-80 rounded border border-surface-3 bg-black/90 p-3 font-mono text-xs text-white">
      <div className="mb-2 font-bold">Measured output (real CallPlayback path)</div>
      {Object.keys(levels).length === 0 && (
        <button id="start-audio" className="rounded bg-violet-600 px-2 py-1" onClick={() => void start()}>
          Start test tones
        </button>
      )}
      {Object.entries(levels).map(([name, values]) => (
        <div key={name} className="mb-2">
          <div>{name}</div>
          {values.map((v, i) => (
            <div key={i} className="flex items-center gap-2">
              <span className="w-14">{eqBands[i]!.frequency} Hz</span>
              <div className="h-2 bg-violet-500" style={{ width: `${Math.max(0, (v + 80) * 2.5)}px` }} />
              <span>{v.toFixed(1)} dB</span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <>
    <CallMixer people={[A, B]} onClose={() => {}} />
    <Meter />
  </>,
);
