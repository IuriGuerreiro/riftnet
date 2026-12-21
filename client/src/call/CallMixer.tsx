import { Button, Modal } from "@/components/form";

import { useNameFor } from "../features/session/useRealtime";
import { myId, useCalls } from "../stores/calls";
import { isParticipantMuted, participantVolume, useAudioSettings } from "./audioPreferences";
import { VolumeControl } from "./AudioSettings";
import { PeerTrustToggle } from "./PeerToPeer";
import { VoiceEqControls } from "./VoiceEqControls";

export function CallMixer({ people, onClose }: { people: bigint[]; onClose: () => void }) {
  const prefs = useAudioSettings();
  const { deafened, speaking, toggleDeafen } = useCalls();
  const localUser = myId();
  const bots = useCalls((s) => s.current?.bots);
  const nameFor = useNameFor();
  return (
    <Modal open title="Call mixer" onClose={onClose}>
      <VolumeControl
        label="Call volume"
        value={prefs.voiceVolume}
        onChange={(voiceVolume) => prefs.update({ voiceVolume })}
      />
      <Button size="sm" variant="secondary" aria-pressed={deafened} onClick={toggleDeafen}>
        {deafened ? "Undeafen" : "Deafen"}
      </Button>
      <VolumeControl
        label="Stream volume"
        value={prefs.streamVolume}
        onChange={(streamVolume) => prefs.update({ streamVolume })}
      />
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={prefs.normalizeVoices}
          onChange={(event) => prefs.update({ normalizeVoices: event.currentTarget.checked })}
        />
        Automatic volume balancing
      </label>
      <p className="text-xs text-muted-foreground">
        Evens out quiet and loud speakers. Your volume and mute settings still apply.
      </p>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={prefs.duckStreams}
          onChange={(event) => prefs.update({ duckStreams: event.currentTarget.checked })}
        />
        Lower stream audio while someone speaks
      </label>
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
              {!bots?.some((b) => b.userId === id) && (
                <PeerTrustToggle friend={id} name={nameFor(id)} />
              )}
            </section>
          );
        })}
    </Modal>
  );
}
