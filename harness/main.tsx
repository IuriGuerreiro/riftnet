// Evidence harness for PR #121. Not shipped.
// Real pieces: CallMixer UI, useAudioSettings store, CallPlayback graph
// (analyser -> gain -> limiter -> output), VoiceLeveler, leveledVolume.
// Simulated: the two remote speakers are synthetic speech-like signals made
// locally instead of decoded WebRTC tracks, and the 90 ms loop below mirrors
// updatePlayback() in stores/calls.ts (that function is module-private).
import "./harness.css";

import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";

import { isParticipantMuted, participantVolume, useAudioSettings } from "@/call/audioPreferences";
import { CallPlayback } from "@/call/callAudio";
import { CallMixer } from "@/call/CallMixer";
import { fromDb, leveledVolume, toDb, VoiceLeveler } from "@/call/voiceLeveler";
import { useCalls } from "@/stores/calls";
import { useProfiles } from "@/stores/profiles";

interface SpeakerSpec {
  id: bigint;
  name: string;
  color: string;
  f0: number;
  targetDb: number;
  noiseDb: number;
  seed: number;
}

const specs: SpeakerSpec[] = [
  { id: 101n, name: "Quiet speaker", color: "#5aa9ff", f0: 125, targetDb: -40, noiseDb: -64, seed: 7 },
  { id: 102n, name: "Loud speaker", color: "#ff9f43", f0: 195, targetDb: -12, noiseDb: -70, seed: 19 },
];

useProfiles.setState({
  byId: Object.fromEntries(
    specs.map((s) => [s.id.toString(), { id: s.id.toString(), displayName: `${s.name} (test signal)`, username: "test" }]),
  ) as never,
});
useAudioSettings.getState().update({ normalizeVoices: false, voiceVolume: 100, people: {}, mutedPeople: {} });

function rng(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

// Speech-like test signal: buzzy pitched source, three formants, syllable
// envelope with pauses, plus a quiet steady noise floor. No real voices.
function makeSpeaker(ctx: AudioContext, spec: SpeakerSpec) {
  const random = rng(spec.seed);
  const osc = ctx.createOscillator();
  osc.type = "sawtooth";
  osc.frequency.value = spec.f0;
  const vibrato = ctx.createOscillator();
  vibrato.frequency.value = 4.5;
  const depth = ctx.createGain();
  depth.gain.value = spec.f0 * 0.04;
  vibrato.connect(depth).connect(osc.frequency);
  const envelope = ctx.createGain();
  envelope.gain.value = 0;
  for (const [freq, q, gain] of [
    [700, 6, 1],
    [1220, 8, 0.6],
    [2600, 10, 0.3],
  ] as const) {
    const band = ctx.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = freq;
    band.Q.value = q;
    const g = ctx.createGain();
    g.gain.value = gain;
    osc.connect(band).connect(g).connect(envelope);
  }
  let t = ctx.currentTime + 0.1;
  const end = t + 900;
  while (t < end) {
    const syllables = 5 + Math.floor(random() * 5);
    for (let i = 0; i < syllables; i++) {
      const dur = 0.12 + random() * 0.16;
      const amp = 0.45 + random() * 0.55;
      envelope.gain.setValueAtTime(0, t);
      envelope.gain.linearRampToValueAtTime(amp, t + 0.02);
      envelope.gain.setValueAtTime(amp, t + dur - 0.03);
      envelope.gain.linearRampToValueAtTime(0, t + dur);
      t += dur + 0.04 + random() * 0.08;
    }
    t += 0.45 + random() * 0.5;
  }
  const level = ctx.createGain();
  level.gain.value = 1;
  const dest = ctx.createMediaStreamDestination();
  envelope.connect(level).connect(dest);
  const noiseBuffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const data = noiseBuffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (random() * 2 - 1) * Math.sqrt(3);
  const noise = ctx.createBufferSource();
  noise.buffer = noiseBuffer;
  noise.loop = true;
  const noiseGain = ctx.createGain();
  noiseGain.gain.value = fromDb(spec.noiseDb);
  noise.connect(noiseGain).connect(dest);
  osc.start();
  vibrato.start();
  noise.start();
  const track = dest.stream.getAudioTracks()[0];
  if (!track) throw new Error("no track");
  return { track, level };
}

function tap(ctx: AudioContext, stream: MediaStream) {
  const source = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 2048;
  const sink = ctx.createGain();
  sink.gain.value = 0;
  source.connect(analyser).connect(sink).connect(ctx.destination);
  const buf = new Float32Array(analyser.fftSize);
  return () => {
    analyser.getFloatTimeDomainData(buf);
    let sum = 0;
    let peak = 0;
    for (const v of buf) {
      sum += v * v;
      peak = Math.max(peak, Math.abs(v));
    }
    return { db: toDb(Math.sqrt(sum / buf.length)), peakDb: toDb(peak) };
  };
}

interface Sample {
  t: number;
  enabled: boolean;
  speakers: { inDb: number; outDb: number; outPeakDb: number; gainDb: number; manual: number }[];
}

interface Live {
  spec: SpeakerSpec;
  playback: CallPlayback;
  leveler: VoiceLeveler;
  input: () => { db: number; peakDb: number };
  output: (() => { db: number; peakDb: number }) | null;
  outStream: MediaStream | null;
  recorder: MediaRecorder | null;
  chunks: Blob[];
  lastSpeech: number;
}

const state = {
  t0: 0,
  live: [] as Live[],
  timeline: [] as Sample[],
  events: [] as { t: number; what: string }[],
  status: "idle",
  calibration: [] as { name: string; gain: number; measuredDb: number }[],
};

const elapsed = () => (performance.now() - state.t0) / 1000;

async function calibrate(ctx: AudioContext, made: { track: MediaStreamTrack; level: GainNode }[]) {
  const reads = made.map((m) => tap(ctx, new MediaStream([m.track])));
  const powers = made.map(() => [] as number[]);
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 50));
    reads.forEach((read, k) => {
      const { db } = read();
      if (db > -60) powers[k]?.push(fromDb(db) ** 2);
    });
  }
  made.forEach((m, k) => {
    const p = powers[k] ?? [];
    const measured = toDb(Math.sqrt(p.reduce((a, b) => a + b, 0) / Math.max(1, p.length)));
    const spec = specs[k];
    if (!spec) return;
    const gain = fromDb(spec.targetDb - measured);
    m.level.gain.value = gain;
    state.calibration.push({ name: spec.name, gain, measuredDb: measured });
  });
}

async function start() {
  state.status = "calibrating";
  const remote = new AudioContext();
  await remote.resume();
  const made = specs.map((s) => makeSpeaker(remote, s));
  await calibrate(remote, made);
  const meter = new AudioContext();
  await meter.resume();
  state.t0 = performance.now();
  state.live = specs.map((spec, k) => {
    const m = made[k];
    if (!m) throw new Error("missing");
    const playback = new CallPlayback();
    playback.attach(m.track);
    return {
      spec,
      playback,
      leveler: new VoiceLeveler(),
      input: tap(meter, new MediaStream([m.track])),
      output: null,
      outStream: null,
      recorder: null,
      chunks: [],
      lastSpeech: -Infinity,
    };
  });
  let last = performance.now();
  // Mirrors the voices loop of updatePlayback() in stores/calls.ts.
  window.setInterval(() => {
    const prefs = useAudioSettings.getState();
    const now = performance.now();
    const step = (now - last) / 1000;
    last = now;
    const voiceVolume = prefs.voiceVolume / 100;
    const speaking: bigint[] = [];
    for (const live of state.live) {
      const id = live.spec.id;
      const volume = !isParticipantMuted(prefs, id) ? (voiceVolume * participantVolume(prefs, id)) / 100 : 0;
      const { rms, peak } = live.playback.levels();
      live.leveler.update(rms, peak, step, volume);
      if (rms >= 0.016) live.lastSpeech = now;
      if (volume > 0 && now - live.lastSpeech < 240) speaking.push(id);
      live.playback.configure(leveledVolume(volume, live.leveler, prefs.normalizeVoices), "");
    }
    const current = useCalls.getState().speaking;
    if (current.length !== speaking.length || speaking.some((id, i) => current[i] !== id))
      useCalls.setState({ speaking });
  }, 90);
  // Find each playback's processed output stream once its graph is live.
  const hook = window.setInterval(() => {
    for (const live of state.live) {
      if (live.output) continue;
      const element = (live.playback as unknown as { audio: HTMLAudioElement }).audio;
      if (!(element.srcObject instanceof MediaStream)) continue;
      live.outStream = element.srcObject;
      live.output = tap(meter, live.outStream);
      const recorder = new MediaRecorder(live.outStream, { mimeType: "audio/webm;codecs=opus", audioBitsPerSecond: 192000 });
      recorder.ondataavailable = (e) => live.chunks.push(e.data);
      recorder.start(1000);
      live.recorder = recorder;
      state.events.push({ t: elapsed(), what: `recording ${live.spec.name}` });
    }
    if (state.live.every((l) => l.output)) {
      window.clearInterval(hook);
      state.status = "running";
    }
  }, 50);
  window.setInterval(() => {
    const prefs = useAudioSettings.getState();
    state.timeline.push({
      t: elapsed(),
      enabled: prefs.normalizeVoices,
      speakers: state.live.map((l) => {
        const i = l.input();
        const o = l.output?.() ?? { db: -120, peakDb: -120 };
        const manual = isParticipantMuted(prefs, l.spec.id) ? 0 : participantVolume(prefs, l.spec.id) / 100;
        return { inDb: i.db, outDb: o.db, outPeakDb: o.peakDb, gainDb: l.leveler.gainInDb(), manual };
      }),
    });
  }, 50);
  let previous = useAudioSettings.getState();
  useAudioSettings.subscribe((next) => {
    if (next.normalizeVoices !== previous.normalizeVoices)
      state.events.push({ t: elapsed(), what: `leveling ${next.normalizeVoices ? "on" : "off"}` });
    if (next.mutedPeople !== previous.mutedPeople) state.events.push({ t: elapsed(), what: `mute ${JSON.stringify(next.mutedPeople)}` });
    if (next.people !== previous.people) state.events.push({ t: elapsed(), what: `volume ${JSON.stringify(next.people)}` });
    previous = next;
  });
}

function gated(values: number[], gateDb = -55) {
  const loud = values.filter((v) => v > gateDb);
  if (loud.length === 0) return -120;
  return toDb(Math.sqrt(loud.reduce((a, v) => a + fromDb(v) ** 2, 0) / loud.length));
}

function stats(from: number, to: number) {
  const rows = state.timeline.filter((s) => s.t >= from && s.t < to);
  return specs.map((spec, k) => {
    const pick = (f: (x: Sample["speakers"][number]) => number) => rows.map((r) => f(r.speakers[k] ?? ({} as never)));
    const speechRows = rows.filter((r) => (r.speakers[k]?.inDb ?? -120) > -55);
    return {
      speaker: spec.name,
      samples: rows.length,
      inputDb: +gated(pick((x) => x.inDb)).toFixed(1),
      outputDb: +gated(speechRows.map((r) => r.speakers[k]?.outDb ?? -120)).toFixed(1),
      outputPeakDb: +Math.max(...pick((x) => x.outPeakDb)).toFixed(1),
      gainDb: +(rows.at(-1)?.speakers[k]?.gainDb ?? 0).toFixed(2),
      gainSpreadDb: +(Math.max(...pick((x) => x.gainDb)) - Math.min(...pick((x) => x.gainDb))).toFixed(2),
    };
  });
}

async function save(prefix: string) {
  for (const live of state.live) {
    const recorder = live.recorder;
    if (!recorder) continue;
    await new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
      recorder.stop();
    });
    const blob = new Blob(live.chunks, { type: "audio/webm" });
    await fetch(`/__save/${prefix}-${live.spec.id}.webm`, { method: "POST", body: blob });
  }
  const report = { calibration: state.calibration, events: state.events, timeline: state.timeline };
  await fetch(`/__save/${prefix}-timeline.json`, { method: "POST", body: JSON.stringify(report) });
  return "saved";
}

Object.assign(window, { harness: { start, stats, save, state } });

const windowSeconds = 50;

function Chart() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let frame = 0;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      const canvas = ref.current;
      const ctx = canvas?.getContext("2d");
      if (!canvas || !ctx) return;
      const w = canvas.width;
      const h = canvas.height;
      const now = state.timeline.at(-1)?.t ?? 0;
      const x = (t: number) => ((t - (now - windowSeconds)) / windowSeconds) * w;
      const y = (db: number) => ((0 - Math.max(-70, Math.min(0, db))) / 70) * h;
      ctx.clearRect(0, 0, w, h);
      const rows = state.timeline.filter((s) => s.t > now - windowSeconds);
      ctx.fillStyle = "rgba(80, 200, 120, 0.14)";
      for (const r of rows) if (r.enabled) ctx.fillRect(x(r.t), 0, Math.ceil(w / (windowSeconds * 20)) + 1, h);
      ctx.strokeStyle = "rgba(255,255,255,0.12)";
      ctx.fillStyle = "rgba(255,255,255,0.55)";
      ctx.font = "11px sans-serif";
      for (const db of [-10, -20, -30, -40, -50, -60]) {
        ctx.beginPath();
        ctx.moveTo(0, y(db));
        ctx.lineTo(w, y(db));
        ctx.stroke();
        ctx.fillText(`${db}`, 4, y(db) - 2);
      }
      specs.forEach((spec, k) => {
        const smooth = (key: "inDb" | "outDb") => {
          ctx.beginPath();
          let acc = -120;
          rows.forEach((r, i) => {
            const v = r.speakers[k]?.[key] ?? -120;
            acc = v > acc ? acc + (v - acc) * 0.35 : acc + (v - acc) * 0.08;
            if (i === 0) ctx.moveTo(x(r.t), y(acc));
            else ctx.lineTo(x(r.t), y(acc));
          });
          ctx.stroke();
        };
        ctx.strokeStyle = spec.color;
        ctx.setLineDash([4, 4]);
        ctx.lineWidth = 1;
        smooth("inDb");
        ctx.setLineDash([]);
        ctx.lineWidth = 2.5;
        smooth("outDb");
      });
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, []);
  return <canvas ref={ref} width={440} height={240} className="w-[440px] h-[240px] rounded bg-black/40" />;
}

function Panel() {
  const [, setTick] = useState(0);
  const [mixer, setMixer] = useState(false);
  const enabled = useAudioSettings((s) => s.normalizeVoices);
  useEffect(() => {
    const id = window.setInterval(() => setTick((n) => n + 1), 250);
    return () => window.clearInterval(id);
  }, []);
  const recent = stats((state.timeline.at(-1)?.t ?? 0) - 4, Infinity);
  return (
    <>
      <div className="fixed left-4 top-4 z-[100] w-[472px] space-y-3 rounded-lg border border-white/10 bg-neutral-900/95 p-4 text-sm text-neutral-100 shadow-xl">
        <div>
          <h1 className="text-base font-semibold">Voice leveling harness</h1>
          <p className="text-xs text-neutral-400">
            Synthetic speech-like test signals through the real CallPlayback graph. Not a live call.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            id="start"
            className="rounded bg-indigo-500 px-3 py-1.5 font-medium disabled:opacity-50"
            disabled={state.status !== "idle"}
            onClick={() => void start()}
          >
            Start test speakers
          </button>
          <button id="open-mixer" className="rounded bg-neutral-700 px-3 py-1.5" onClick={() => setMixer(true)}>
            Open call mixer
          </button>
          <span className="text-xs text-neutral-400">{state.status}</span>
        </div>
        <div className="flex items-center gap-2">
          <span className={`rounded px-2 py-0.5 text-xs font-semibold ${enabled ? "bg-emerald-600" : "bg-neutral-700"}`}>
            Leveling {enabled ? "ON" : "OFF"}
          </span>
          <span className="text-xs text-neutral-400">t = {(state.timeline.at(-1)?.t ?? 0).toFixed(1)} s</span>
        </div>
        <table className="w-full text-xs tabular-nums">
          <thead className="text-neutral-400">
            <tr>
              <th className="text-left font-normal">Speaker (last 4 s)</th>
              <th className="text-right font-normal">In dBFS</th>
              <th className="text-right font-normal">Out dBFS</th>
              <th className="text-right font-normal">Peak</th>
              <th className="text-right font-normal">Leveler</th>
            </tr>
          </thead>
          <tbody>
            {recent.map((r, k) => (
              <tr key={r.speaker}>
                <td style={{ color: specs[k]?.color }}>{r.speaker}</td>
                <td className="text-right">{r.inputDb.toFixed(1)}</td>
                <td className="text-right font-semibold">{r.outputDb.toFixed(1)}</td>
                <td className="text-right">{r.outputPeakDb.toFixed(1)}</td>
                <td className="text-right">{r.gainDb >= 0 ? "+" : ""}{r.gainDb.toFixed(1)} dB</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="text-xs">
          Loudness gap between speakers (output):{" "}
          <span className="font-semibold">
            {Math.abs((recent[0]?.outputDb ?? 0) - (recent[1]?.outputDb ?? 0)).toFixed(1)} dB
          </span>
        </div>
        <Chart />
        <p className="text-[11px] text-neutral-400">
          Solid: processed output. Dashed: input before processing. Green band: leveling on. Range 0 to −70 dBFS, last {windowSeconds} s.
        </p>
      </div>
      {mixer && <CallMixer people={specs.map((s) => s.id)} onClose={() => setMixer(false)} />}
    </>
  );
}

const root = document.getElementById("root");
if (root) createRoot(root).render(<Panel />);
