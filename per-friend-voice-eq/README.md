# Evidence: per-friend voice EQ (PR #119)

Captured 2026-12-12 from the PR head `0e15dc8`, running the real client code in Chromium (Vite dev server).

## Setup (what is real and what is simulated)

- **Real:** `CallMixer`, `VoiceEqControls`, the `useVoiceEq` store and its localStorage save, and `CallPlayback` with its
  Web Audio graph (analyser → EQ → gain → limiter → output stream).
- **Simulated:** no backend, no WebRTC, no real people. `harness/__eqHarness.tsx` renders the mixer for two fake
  friends ("Test Friend A", "Test Friend B"). It feeds each one's `CallPlayback` with a synthetic `MediaStreamTrack`
  made of five equal sine tones (100, 400, 1500, 4000, 10000 Hz, matching the EQ band centres).
- The harness copies the 3-line glue from `stores/calls.ts` (`playback.setEq(voiceEqFor(people, id))` on store
  change). The real `calls.ts` / `attachRemoteAudio` path was **not** exercised.
- Measurements tap the actual `CallPlayback` output stream (post-EQ, post-gain, post-limiter) with an AnalyserNode
  (FFT 16384, 20 frames averaged).
- UI input was real pointer clicks on the sliders and the Reset EQ button.

## Live measurements (dBFS at each tone, real CallPlayback output)

| State | Friend | 100 Hz | 400 Hz | 1.5 kHz | 4 kHz | 10 kHz |
|---|---|---|---|---|---|---|
| 1. Flat | A | -42.4 | -43.3 | -42.3 | -42.8 | -42.8 |
| 1. Flat | B | -42.4 | -43.3 | -42.3 | -42.8 | -42.8 |
| 2. A: Bass +12, Treble -12 | A | **-36.4** | -43.2 | -42.3 | -43.0 | **-48.8** |
| 2. A: Bass +12, Treble -12 | B | -42.4 | -43.3 | -42.3 | -42.8 | -42.8 |
| 3. A: Reset EQ | A | -42.4 | -43.3 | -42.3 | -42.8 | -42.8 |
| 3. A: Reset EQ | B | -42.4 | -43.3 | -42.3 | -42.8 | -42.8 |

Change for Friend A in state 2: **+6.0, +0.1, 0.0, -0.2, -6.0 dB**.
Predicted by `BiquadFilterNode.getFrequencyResponse` for the same settings: **+6.0, +0.1, 0.0, -0.2, -6.0 dB**.

Shelf filters give half their gain at the corner frequency. So "Bass +12 dB" means +6 dB at 100 Hz and up to +12 dB
below that. The same applies to Treble at 10 kHz.

## Matched audio clips (2 s each, Opus/WebM, recorded from the real output stream)

`1-flat-*`, `2-changed-*`, `3-reset-*` for each friend. Offline tone analysis (`harness/tones.py`, ffmpeg decode +
Goertzel, 1 s window), change vs. the flat clip:

```
2-changed-friend-a   +6.1  +0.0  +0.7  -0.2  -6.5
2-changed-friend-b   +0.0  -0.0  -0.0  +0.0  +0.0
3-reset-friend-a     -0.0  -0.0  -0.0  +0.0  -0.0
3-reset-friend-b     +0.0  -0.0  -0.0  +0.0  +0.0
```

The extra ±0.5 dB against the live numbers comes from Opus encoding.

## Saved settings

- After the change: `{"people":{"900000000000000001":[12,0,0,0,-12]}}`. Friend B is not stored.
- After Reset EQ: `{"people":{}}`.
- Reload test: seeded `[4,0,-3,0,0]` for A and reloaded. The UI showed A as "Equalizer · Custom" with sliders 4/0/-3/0/0,
  B stayed flat, and A's output measured +2.3 dB at 100 Hz and -2.7 dB at 1.5 kHz relative to B.

## Files

- `eq-change-and-reset.mp4` / `.gif`: screen recording of change → Friend B unchanged → reset.
- `01`–`05` PNG screenshots.
- `clip-analysis.txt`: full output of `tones.py`.
- `harness/`: the throwaway harness. It is not part of the PR.
