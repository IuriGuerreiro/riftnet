import { ChevronDown, Headphones, Mic, Volume2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { Button, ConfirmDialog, ErrorText, fieldClass } from "@/components/form";
import { SettingSwitch } from "@/features/settings/SettingSwitch";

import { windowsDesktop } from "../platform/desktop";
import { activeAudioDevices, mediaConnection, useCalls } from "../stores/calls";
import {
  audioDefaults,
  type AudioPreferences,
  clipLengths,
  pushKeys,
  useAudioSettings,
} from "./audioPreferences";
import { canSelectOutput, captureMicrophone, type Microphone, routeOutput } from "./callAudio";
import { GraphicsCardSetting } from "./GraphicsCardSetting";
import { qualities, qualityNames } from "./streamQuality";
import { type ActiveSuppressor, suppressionNotice, suppressorNames } from "./suppression";

const selectClass = `${fieldClass} h-9 py-1`;

export function VolumeControl({
  label,
  value,
  onChange,
  max = 100,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  max?: number;
}) {
  return (
    <label className="block text-sm">
      <span className="flex justify-between gap-2">
        {label}
        <span className="font-mono text-muted-foreground tabular-nums">{value}%</span>
      </span>
      <input
        type="range"
        min={0}
        max={max}
        value={value}
        aria-valuetext={`${value}%`}
        onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
        className="mt-1 w-full accent-[var(--rift-violet)]"
      />
    </label>
  );
}

function useAudioDevices() {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const refreshDevices = useCallback(async () => {
    setDevices(await navigator.mediaDevices.enumerateDevices());
  }, []);

  useEffect(() => {
    const refresh = () => void refreshDevices().catch(() => {});
    refresh();
    if (!window.isSecureContext) return;
    navigator.mediaDevices.addEventListener("devicechange", refresh);
    return () => navigator.mediaDevices.removeEventListener("devicechange", refresh);
  }, [refreshDevices]);

  return { devices, refreshDevices };
}

function AudioControls({
  input = false,
  devices,
}: {
  input?: boolean;
  devices: MediaDeviceInfo[];
}) {
  const { inputId, outputId, inputVolume, voiceVolume, update } = useAudioSettings();
  const sinkSupported = canSelectOutput(HTMLAudioElement.prototype);

  function options(kind: MediaDeviceKind, selected: string) {
    const available = devices.filter(
      (device) => device.kind === kind && device.deviceId && device.deviceId !== "default",
    );
    return (
      <>
        <option value="">System default</option>
        {selected && !available.some((device) => device.deviceId === selected) && (
          <option value={selected}>Saved device unavailable</option>
        )}
        {available.map((device, index) => (
          <option key={device.deviceId} value={device.deviceId}>
            {device.label || `Device ${index + 1}`}
          </option>
        ))}
      </>
    );
  }

  return input ? (
    <>
      <label className="block space-y-1 text-sm">
        <span>Input device</span>
        <select
          className={selectClass}
          value={inputId}
          onChange={(event) => update({ inputId: event.currentTarget.value })}
        >
          {options("audioinput", inputId)}
        </select>
      </label>
      <VolumeControl
        label="Input volume"
        value={inputVolume}
        max={200}
        onChange={(value) => update({ inputVolume: value })}
      />
    </>
  ) : (
    <>
      <label className="block space-y-1 text-sm">
        <span>Output device</span>
        <select
          className={selectClass}
          disabled={!sinkSupported}
          value={sinkSupported ? outputId : ""}
          onChange={(event) => update({ outputId: event.currentTarget.value })}
        >
          {options("audiooutput", outputId)}
        </select>
      </label>
      {!sinkSupported && (
        <p className="text-xs text-muted-foreground">This client uses the system output.</p>
      )}
      <VolumeControl
        label="Call volume"
        value={voiceVolume}
        onChange={(value) => update({ voiceVolume: value })}
      />
    </>
  );
}

function NoiseControls({ onSuppressionChange }: { onSuppressionChange?: () => void }) {
  const { suppression, suppressionStrength, update } = useAudioSettings();
  return (
    <>
      <label className="block space-y-1 text-sm">
        <span>Noise suppression</span>
        <select
          className={selectClass}
          value={suppression}
          onChange={(event) => {
            const value = event.currentTarget.value;
            if (
              value === "off" ||
              value === "standard" ||
              value === "enhanced" ||
              value === "deep"
            ) {
              onSuppressionChange?.();
              update({ suppression: value });
            }
          }}
        >
          <option value="deep">Best · DeepFilterNet</option>
          <option value="enhanced">Enhanced · RNNoise</option>
          <option value="standard">Standard</option>
          <option value="off">Off</option>
        </select>
      </label>
      {suppression === "deep" && (
        <VolumeControl
          label="Suppression strength"
          value={suppressionStrength}
          max={100}
          onChange={(value) => update({ suppressionStrength: value })}
        />
      )}
    </>
  );
}

function InputMode() {
  const { inputMode, automaticSensitivity, sensitivity, update } = useAudioSettings();
  return (
    <>
      <label className="block space-y-1 text-sm">
        <span>When to transmit</span>
        <select
          className={selectClass}
          value={inputMode}
          onChange={(event) => {
            const value = event.currentTarget.value;
            if (value === "open" || value === "voice" || value === "push")
              update({ inputMode: value });
          }}
        >
          <option value="open">Open mic</option>
          <option value="voice">Voice activation</option>
          <option value="push">Push to talk</option>
        </select>
      </label>
      {inputMode === "voice" && (
        <>
          <Toggle
            label="Automatic sensitivity"
            checked={automaticSensitivity}
            onChange={(value) => update({ automaticSensitivity: value })}
          />
          {!automaticSensitivity && (
            <VolumeControl
              label="Sensitivity"
              value={sensitivity}
              onChange={(value) => update({ sensitivity: value })}
            />
          )}
        </>
      )}
    </>
  );
}

export function QuickAudioSettings({ input }: { input: boolean }) {
  const { devices } = useAudioDevices();
  const { streamVolume, update } = useAudioSettings();
  return (
    <>
      <AudioControls input={input} devices={devices} />
      {input ? (
        <>
          <NoiseControls />
          <InputMode />
        </>
      ) : (
        <VolumeControl
          label="Stream volume"
          value={streamVolume}
          onChange={(value) => update({ streamVolume: value })}
        />
      )}
    </>
  );
}

const modes = [
  ["open", "Open mic", "Your mic stays on until you mute it."],
  ["voice", "Voice activation", "Your mic turns on when you speak."],
  ["push", "Push to talk", "Hold a key to speak."],
] as const;

export function VoiceSettings() {
  const [resetting, setResetting] = useState(false);
  const {
    inputId,
    outputId,
    inputVolume,
    voiceVolume,
    suppression,
    suppressionStrength,
    echoCancellation,
    autoGainControl,
    inputMode,
    automaticSensitivity,
    sensitivity,
    streamVolume,
    pushKey,
    releaseDelay,
    update,
  } = useAudioSettings();
  const shareQuality = useAudioSettings((state) => state.shareQuality);
  const shareAudio = useAudioSettings((state) => state.shareAudio);
  const clipSeconds = useAudioSettings((state) => state.clipSeconds);
  const joined = useCalls((state) => state.joined);
  const shortcutStatus = useCalls((state) => state.shortcutStatus);
  const activeError = useCalls((state) => (state.current ? state.audioError : null));
  const activeStatus = useCalls((state) => (state.current ? state.audioStatus : null));
  const { devices, refreshDevices } = useAudioDevices();
  const [test, setTest] = useState(false);
  const [level, setLevel] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [running, setRunning] = useState<ActiveSuppressor | null>(null);
  const micRef = useRef<Microphone | null>(null);
  const monitorRef = useRef<HTMLAudioElement>(null);
  const conRef = useRef<AudioContext | null>(null);
  useEffect(() => {
    const monitor = monitorRef.current;
    if (!test || !monitor) return;
    let dispose = () => {};
    let cancelled = false;
    let frame = 0;
    const prefs = {
      ...useAudioSettings.getState(),
      inputId,
      suppression,
      echoCancellation,
      autoGainControl,
    };
    void captureMicrophone(prefs, false, true)
      .then(async (mic) => {
        if (cancelled) {
          mic.close();
          return;
        }
        dispose = mic.close;
        micRef.current = mic;
        mic.setVolume(useAudioSettings.getState().inputVolume);
        mic.setStrength(useAudioSettings.getState().suppressionStrength);
        const showSuppressor = () => {
          if (cancelled) return;
          setRunning(mic.suppressor);
          setStatus(suppressionNotice(suppression, mic.suppressor) || null);
        };
        mic.onSuppressorChange = showSuppressor;
        showSuppressor();
        monitor.srcObject = new MediaStream([mic.track]);
        await monitor.play();
        await refreshDevices();
        const analyser = mic.analyser;
        if (!analyser) return;
        const samples = new Float32Array(analyser.fftSize);
        function sample(node: AnalyserNode) {
          if (cancelled) return;
          node.getFloatTimeDomainData(samples);
          setLevel(
            Math.min(
              1,
              samples.reduce((peak, value) => Math.max(peak, Math.abs(value)), 0),
            ),
          );
          frame = requestAnimationFrame(() => sample(node));
        }
        sample(analyser);
      })
      .catch((failure: unknown) => {
        if (cancelled) return;
        setError(failure instanceof Error ? failure.message : "Could not test microphone");
        setTest(false);
      });
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      micRef.current = null;
      setRunning(null);
      monitor.srcObject = null;
      dispose();
    };
  }, [test, inputId, suppression, echoCancellation, autoGainControl, refreshDevices]);

  useEffect(() => {
    micRef.current?.setVolume(inputVolume);
  }, [inputVolume]);

  useEffect(() => {
    micRef.current?.setStrength(suppressionStrength);
  }, [suppressionStrength]);

  useEffect(() => {
    if (monitorRef.current)
      void routeOutput(monitorRef.current, outputId).catch(() =>
        setError("Using the system output."),
      );
  }, [outputId]);

  useEffect(
    () => () => {
      void conRef.current?.close();
    },
    [],
  );

  async function testSpeaker() {
    setError(null);
    await conRef.current?.close().catch(() => {});
    const context = new AudioContext();
    conRef.current = context;
    try {
      void context.resume().catch(() => {});
      const audio = new Audio();
      const output = context.createMediaStreamDestination();
      audio.srcObject = output.stream;
      await routeOutput(audio, outputId).catch(() => setError("Using the system output."));
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const now = context.currentTime;
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime((0.12 * voiceVolume) / 100, now + 0.03);
      gain.gain.linearRampToValueAtTime(0, now + 0.45);
      oscillator.frequency.value = 523.25;
      oscillator.connect(gain).connect(output);
      await audio.play();
      oscillator.start();
      oscillator.stop(context.currentTime + 0.5);
      oscillator.onended = () => {
        audio.srcObject = null;
        void context.close();
        if (conRef.current === context) conRef.current = null;
      };
    } catch {
      if (context.state !== "closed") void context.close();
      if (conRef.current === context) conRef.current = null;
      setError("Could not play the test sound.");
    }
  }

  return (
    <div className="space-y-6 [&_h3]:text-[15px] [&_h3]:font-semibold">
      <div className="grid gap-4 sm:grid-cols-2">
        <section className="min-w-0 space-y-4 rounded-xl border border-border bg-surface-1/50 p-4">
          <h3 className="flex items-center gap-2">
            <Mic className="size-4 text-brand-text" />
            Microphone
          </h3>
          <AudioControls input devices={devices} />
          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="secondary"
              size="sm"
              aria-pressed={test}
              onClick={() => {
                setError(null);
                setStatus(null);
                setLevel(0);
                setTest(!test);
              }}
            >
              {test ? "Stop mic test" : "Test microphone"}
            </Button>
            <div
              className="h-2 min-w-16 flex-1 overflow-hidden rounded-full bg-surface-4"
              role="meter"
              aria-label="Microphone level"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={test ? Math.round(level * 100) : 0}
            >
              <div
                className={level >= 0.98 ? "h-full bg-destructive" : "h-full bg-success"}
                style={{ width: test ? `${level * 100}%` : "0%" }}
              />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Use headphones to hear your mic without echo.
            {test && running && ` Using ${suppressorNames[running]}.`}
          </p>
          {test && level >= 0.98 && (
            <p role="status" className="text-sm text-warning">
              Your mic is too loud. Lower the input volume.
            </p>
          )}
          <audio ref={monitorRef} />
        </section>
        <section className="min-w-0 space-y-4 rounded-xl border border-border bg-surface-1/50 p-4">
          <h3 className="flex items-center gap-2">
            <Headphones className="size-4 text-brand-text" />
            Speakers
          </h3>
          <AudioControls devices={devices} />
          <Button variant="secondary" size="sm" onClick={() => void testSpeaker()}>
            <Volume2 />
            Play test sound
          </Button>
          <p className="text-xs text-muted-foreground">
            Listen for a short tone at your call volume.
          </p>
        </section>
      </div>
      {(status ?? activeStatus) && (
        <p role="status" className="text-sm text-muted-foreground">
          {status ?? activeStatus}
        </p>
      )}
      <ErrorText error={error ?? activeError} />
      <section className="space-y-3">
        <h3>Input mode</h3>
        <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Input mode">
          {modes.map(([mode, label]) => (
            <label
              key={mode}
              className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-border px-2 py-2 text-center text-sm hover:bg-surface-1 has-checked:border-brand has-checked:bg-brand/10"
            >
              <input
                type="radio"
                name="input-mode"
                value={mode}
                checked={inputMode === mode}
                onChange={() => update({ inputMode: mode })}
                className="accent-[var(--rift-violet)]"
              />
              {label}
            </label>
          ))}
        </div>
        <p className="text-[13px] text-muted-foreground">
          {modes.find(([mode]) => mode === inputMode)?.[2]}
        </p>
        {inputMode === "voice" && (
          <>
            <SettingSwitch
              label="Automatic sensitivity"
              hint="Adjust the voice threshold to background noise."
              checked={automaticSensitivity}
              onChange={(value) => update({ automaticSensitivity: value })}
            />
            {!automaticSensitivity && (
              <VolumeControl
                label="Sensitivity"
                value={sensitivity}
                onChange={(value) => update({ sensitivity: value })}
              />
            )}
          </>
        )}
        {inputMode === "push" && (
          <>
            <label className="block space-y-1 text-sm">
              <span>Push-to-talk key</span>
              <select
                className={selectClass}
                value={pushKey}
                onChange={(event) => {
                  const key = pushKeys.find((value) => value === event.currentTarget.value);
                  if (key) update({ pushKey: key });
                }}
              >
                {pushKeys.map((key) => (
                  <option key={key}>{key}</option>
                ))}
              </select>
            </label>
            <label className="block text-sm">
              <span className="flex justify-between">
                Release delay <span>{releaseDelay} ms</span>
              </span>
              <input
                type="range"
                min={0}
                max={1000}
                step={25}
                value={releaseDelay}
                onChange={(event) => update({ releaseDelay: event.currentTarget.valueAsNumber })}
                className="mt-1 w-full accent-[var(--rift-violet)]"
              />
            </label>
            {shortcutStatus && (
              <p role="status" className="text-xs text-muted-foreground">
                {shortcutStatus}
              </p>
            )}
          </>
        )}
      </section>
      <section className="space-y-4 border-t border-border pt-5">
        <h3>Voice processing</h3>
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <NoiseControls onSuppressionChange={() => setStatus(null)} />
        </div>
        <p className="text-[13px] text-muted-foreground">
          Filter out background sounds like typing and fans. Stronger filters use more CPU.
        </p>
        <details className="group space-y-3">
          <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-medium text-brand-text">
            Advanced microphone settings <ChevronDown className="size-4 group-open:rotate-180" />
          </summary>
          <p className="text-[13px] text-muted-foreground">
            Presets reset input volume to 100%, select open mic and adjust noise filtering.
          </p>
          <div className="flex flex-wrap gap-2" aria-label="Microphone presets">
            {Object.entries(presets).map(([label, prefs]) => (
              <Button
                key={label}
                size="sm"
                variant="secondary"
                onClick={() => {
                  setStatus(null);
                  update(prefs);
                }}
              >
                {label}
              </Button>
            ))}
          </div>
          <SettingSwitch
            label="Echo cancellation"
            hint="Keep speaker audio from feeding back into your mic."
            checked={echoCancellation}
            onChange={(value) => update({ echoCancellation: value })}
          />
          <SettingSwitch
            label="Automatic microphone gain"
            hint="Keep your voice at a steady volume."
            checked={autoGainControl}
            onChange={(value) => update({ autoGainControl: value })}
          />
        </details>
      </section>
      <section className="space-y-3 border-t border-border pt-4">
        <h3>Screen sharing and clips</h3>
        <label className="block space-y-1 text-sm">
          <span>Stream quality</span>
          <select
            className={selectClass}
            value={shareQuality}
            onChange={(event) => {
              const quality = qualityNames.find((name) => name === event.currentTarget.value);
              if (quality) update({ shareQuality: quality });
            }}
          >
            {qualityNames.map((name) => (
              <option key={name} value={name}>
                {qualities[name].height}p · {qualities[name].framerate} FPS
                {qualities[name].framerate === 120 ? " (experimental)" : ""}
              </option>
            ))}
          </select>
          <span className="block text-xs text-muted-foreground">
            You can change this while sharing. Up to {qualities[shareQuality].bitrate / 1e6} Mbps,
            depending on your display, graphics card and connection. Settings above 1080p · 60 FPS
            need a strong graphics card.
          </span>
        </label>
        {windowsDesktop && <GraphicsCardSetting />}
        <VolumeControl
          label="Stream volume"
          value={streamVolume}
          onChange={(value) => update({ streamVolume: value })}
        />
        <SettingSwitch
          label="Share screen audio"
          hint="Include sound when the selected screen or tab supports it."
          checked={shareAudio}
          onChange={(value) => update({ shareAudio: value })}
        />
        <label className="block space-y-1 text-sm">
          <span>Clip length</span>
          <select
            className={selectClass}
            value={clipSeconds}
            onChange={(event) => {
              const seconds = clipLengths.find((n) => String(n) === event.currentTarget.value);
              if (seconds) update({ clipSeconds: seconds });
            }}
          >
            {clipLengths.map((seconds) => (
              <option key={seconds} value={seconds}>
                {seconds} seconds
              </option>
            ))}
          </select>
          <span className="block text-xs text-muted-foreground">
            Clips can be up to twice this length. Changes apply next time you enable Clips.
          </span>
        </label>
      </section>
      {joined && (
        <AudioDiagnostics output={devices.find((device) => device.deviceId === outputId)?.label} />
      )}
      <Button size="sm" variant="ghost" onClick={() => setResetting(true)}>
        Reset audio defaults
      </Button>
      <ConfirmDialog
        open={resetting}
        title="Reset audio settings?"
        confirmLabel="Reset"
        onClose={() => setResetting(false)}
        onConfirm={() => {
          update(audioDefaults);
          setResetting(false);
        }}
      >
        This resets your devices, voice, playback and screen sharing preferences. Individual volume
        and mute settings stay the same.
      </ConfirmDialog>
    </div>
  );
}

const presets: Record<string, Partial<AudioPreferences>> = {
  Headset: {
    echoCancellation: false,
    autoGainControl: true,
    suppression: "deep",
    inputMode: "open",
    inputVolume: 100,
  },
  Speakers: {
    echoCancellation: true,
    autoGainControl: true,
    suppression: "deep",
    inputMode: "open",
    inputVolume: 100,
  },
  Music: {
    echoCancellation: false,
    autoGainControl: false,
    suppression: "off",
    inputMode: "open",
    inputVolume: 100,
  },
};

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input
        type="checkbox"
        className="accent-current"
        checked={checked}
        onChange={(event) => onChange(event.currentTarget.checked)}
      />
      {label}
    </label>
  );
}

function AudioDiagnostics({ output }: { output?: string }) {
  const [readout, setReadout] = useState<{
    rtt?: number;
    jitter?: number;
    lost?: number;
    sending: boolean;
  } | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    let alive = true;
    let lastSent: number | undefined;
    async function sample() {
      const stats = await mediaConnection()?.getStats();
      if (!stats || !alive) return;
      const snapshot: NonNullable<typeof readout> = { sending: false };
      let sent = 0;
      stats.forEach(
        (report: {
          type: string;
          nominated?: boolean;
          currentRoundTripTime?: number;
          kind?: string;
          jitter?: number;
          packetsLost?: number;
          packetsSent?: number;
        }) => {
          if (
            report.type === "candidate-pair" &&
            report.nominated &&
            report.currentRoundTripTime !== undefined
          )
            snapshot.rtt = Math.round(report.currentRoundTripTime * 1000);
          if (report.type === "inbound-rtp" && report.kind === "audio") {
            if (report.jitter !== undefined)
              snapshot.jitter = Math.max(snapshot.jitter ?? 0, Math.round(report.jitter * 1000));
            if (report.packetsLost !== undefined)
              snapshot.lost = (snapshot.lost ?? 0) + report.packetsLost;
          }
          if (
            report.type === "outbound-rtp" &&
            report.kind === "audio" &&
            report.packetsSent !== undefined
          ) {
            sent += report.packetsSent;
          }
        },
      );
      snapshot.sending = lastSent !== undefined && sent > lastSent;
      lastSent = sent;
      setReadout(snapshot);
    }
    const update = () => void sample().catch(() => {});
    update();
    const timer = window.setInterval(update, 1000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [open]);
  const { input } = activeAudioDevices();
  return (
    <details
      className="space-y-3 border-t border-border pt-4"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="cursor-pointer font-semibold">Call diagnostics</summary>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt>Microphone</dt>
        <dd>{input ?? "Unavailable"}</dd>
        <dt>Output selection</dt>
        <dd>{output ?? "System default"}</dd>
        <dt>Outgoing audio</dt>
        <dd>{readout?.sending ? "Packets sending" : "Waiting for packets"}</dd>
        <dt>Round-trip time</dt>
        <dd>{readout?.rtt === undefined ? "—" : `${readout.rtt} ms`}</dd>
        <dt>Jitter</dt>
        <dd>{readout?.jitter === undefined ? "—" : `${readout.jitter} ms`}</dd>
        <dt>Packets lost</dt>
        <dd>{readout?.lost ?? "—"}</dd>
      </dl>
    </details>
  );
}
