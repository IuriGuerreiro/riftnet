import { Button, Modal } from "@/components/form";

import { useNameFor } from "../features/session/useRealtime";
import { myId, useCalls } from "../stores/calls";
import { isParticipantMuted, participantVolume, useAudioSettings } from "./audioPreferences";
import { AudioToggle, AudioVolume, VolumeControl } from "./AudioSettings";
import { VoiceEqControls } from "./VoiceEqControls";

export function CallMixer({ people, onClose }: { people: bigint[]; onClose: () => void }) {
  const prefs = useAudioSettings();
  const { deafened, speaking, toggleDeafen } = useCalls();
  const localUser = myId();
  const nameFor = useNameFor();
  return (
    <Modal open title="Call mixer" onClose={onClose}>
      <AudioVolume label="Call volume" setting="voiceVolume" />
      <Button size="sm" variant="secondary" aria-pressed={deafened} onClick={toggleDeafen}>
        {deafened ? "Undeafen" : "Deafen"}
      </Button>
      <AudioVolume label="Stream volume" setting="streamVolume" />
      <AudioToggle label="Automatic volume balancing" setting="normalizeVoices" />
      <p className="text-xs text-muted-foreground">
        Evens out quiet and loud speakers. Your volume and mute settings still apply.
      </p>
      <AudioToggle label="Lower stream audio while someone speaks" setting="duckStreams" />
      {people
        .filter((id) => id !== localUser)
        .map((id) => {
          const volume = participantVolume(prefs, id);
          const muted = isParticipantMuted(prefs, id);
          return (
            <section key={id.toString()} className="space-y-2 border-t border-surface-3 pt-3">
              <VolumeControl
                label={speaking.includes(id) ? `${nameFor(id)} · Speaking` : nameFor(id)}
                value={volume}
                max={200}
                onChange={(next) => prefs.setPersonVolume(id, next)}
              />
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => prefs.togglePersonMute(id)}>
                  {muted ? "Unmute locally" : "Mute locally"}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    prefs.setPersonVolume(id, 100);
                    if (muted) prefs.togglePersonMute(id);
                  }}
                >
                  Reset volume
                </Button>
              </div>
              <VoiceEqControls userId={id} name={nameFor(id)} />
            </section>
          );
        })}
    </Modal>
  );
}
