import { Button } from "@/components/form";

import { EQ_LIMIT_DB, eqBands, isFlatEq, useVoiceEq, voiceEqFor } from "./voiceEq";

const formatDb = (gain: number) => `${gain > 0 ? "+" : ""}${gain} dB`;
const formatHz = (hz: number) => (hz >= 1000 ? `${hz / 1000} kHz` : `${hz} Hz`);

export function VoiceEqControls({ userId, name }: { userId: bigint; name: string }) {
  const { people, setBand, reset } = useVoiceEq();
  const gains = voiceEqFor(people, userId);
  const flat = isFlatEq(gains);
  return (
    <details className="text-sm">
      <summary className="cursor-pointer select-none text-muted-foreground">
        Equalizer{flat ? "" : " · Custom"}
      </summary>
      <div className="mt-2 space-y-2" role="group" aria-label={`Equalizer for ${name}`}>
        {eqBands.map((band, index) => {
          const gain = gains[index] ?? 0;
          return (
            <label key={band.frequency} className="block">
              <span className="flex justify-between gap-2">
                <span>
                  {band.label}{" "}
                  <span className="text-muted-foreground">{formatHz(band.frequency)}</span>
                </span>
                <span className="font-mono text-muted-foreground tabular-nums">
                  {formatDb(gain)}
                </span>
              </span>
              <input
                type="range"
                min={-EQ_LIMIT_DB}
                max={EQ_LIMIT_DB}
                step={1}
                value={gain}
                aria-valuetext={formatDb(gain)}
                onChange={(event) => setBand(userId, index, event.currentTarget.valueAsNumber)}
                className="mt-1 w-full accent-[var(--rift-violet)]"
              />
            </label>
          );
        })}
        <Button size="sm" variant="ghost" disabled={flat} onClick={() => reset(userId)}>
          Reset EQ
        </Button>
      </div>
    </details>
  );
}
