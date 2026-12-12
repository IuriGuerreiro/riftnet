# Evidence for PR #121: automatic voice leveling

This branch holds evidence only. It is not meant to be merged.

## What was run

- The real `CallMixer` component, the real `useAudioSettings` store, and the real `CallPlayback` audio graph (analyser → gain → limiter → output), running in Chromium from the PR branch (`t3/automatic-voice-leveling`).
- The harness (`harness/`) wires them together with Vite and records the **processed output stream** of each `CallPlayback` with `MediaRecorder`.

### What is simulated

- **No live call.** The two "remote speakers" are synthetic speech-like signals made in the page: a buzzy pitched tone through three formant filters, cut into syllables with pauses, plus a quiet steady noise floor. No real voices are used.
- They come in as local `MediaStreamTrack`s, not decoded WebRTC tracks. No network or Opus decode sits in front of `CallPlayback`.
- `updatePlayback()` in `stores/calls.ts` is module-private, so the harness runs a copy of its 90 ms voices loop. That copy calls the same `levels()`, `VoiceLeveler.update()`, `leveledVolume()` and `configure()`.
- Input levels were calibrated to about −40 dBFS (quiet) and −12 dBFS (loud).

## Results (ffmpeg EBU R128 on the recorded output)

| Segment | Quiet speaker | Loud speaker | Gap |
|---|---|---|---|
| Leveling OFF (6–16 s) | −39.6 LUFS, −23.2 dBTP | −13.1 LUFS, −0.3 dBTP | **26.5 LU** |
| Leveling ON (24–38 s) | −27.5 LUFS, −11.2 dBTP | −22.4 LUFS, −7.8 dBTP | **5.1 LU** |
| ON + quiet muted (42–52 s) | −70.0 LUFS (silent) | −22.3 LUFS | mute wins |
| ON + quiet at 48 % (66–78 s) | −34.0 LUFS (−6.5 LU, expected −6.4) | −22.7 LUFS | manual gain kept |
| Leveling OFF again (86–94 s) | −39.4 LUFS | −12.7 LUFS, +0.1 dBTP | back to 26.7 LU |

- Gap between speakers: 26.5 LU → 5.1 LU.
- With leveling ON, peaks stay at or below −7.8 dBTP (true peak, dB relative to full scale). Leveling adds no clipping.
- The loud speaker reaches −0.3 / +0.1 dBTP only with leveling OFF. That is the existing limiter path, which this PR doesn't change.
- Gain movement with leveling ON and settled: quiet speaker 0 dB (pinned at the +12 dB cap), loud speaker 1.5 dB peak-to-peak over 14 s. There's no syllable-rate pumping.
- Full numbers: `loudness.txt`. Per-50 ms meter data: `raw/timeline.json`.

## Files

- `screenshots/`: the real mixer UI at each step: OFF, ON, ON with mute, ON with 48 % volume, OFF again.
- `voice-leveling-demo.mp4`: the whole 100 s run, screen only (no audio). `toggle-on.gif`: the moment leveling turns on.
- `loudness-timeline.png` / `.svg`: output loudness and leveler gain over the run.
- `audio/`: MP3s cut from the recorded output: `off-mix` vs `on-mix` (both speakers together), per-speaker `off-101`/`on-101` (quiet) and `off-102`/`on-102` (loud), `toggle-mix` (crosses the switch at about 8 s), `muted-mix`, `manual48-mix`.
- `raw/`: the original Opus recordings of each speaker's processed output.

## Gaps

- Not tested in a real two-person call over the media server.
- The quiet speaker needed +18 dB to reach the −22 dBFS target, but boost is capped at +12 dB. So about 5 LU of gap remains.
- The leveler keeps adapting while the toggle is off. Turning it on therefore applies the full gain at once (smoothed over about 15 ms) instead of ramping in.
