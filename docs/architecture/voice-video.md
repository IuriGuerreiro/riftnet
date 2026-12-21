# Voice and video

## In plain terms

This page explains how Riftnet handles live audio and screen video today, and how we plan to expand it later.

**Today:** Voice calls and screen sharing run over WebRTC through our Rust media server (SFU). Both the web app and the Electron desktop app use the same Chromium WebRTC stack, with built-in DeepFilterNet noise suppression, per-person audio mixing, and screen sharing at up to 1440p. In a 1-on-1 call, both people can agree to switch to a direct peer-to-peer link.

**Planned (not shipped yet):** Peer-to-peer for groups, TURN relay fallback (`coturn`), simulcast for larger groups, camera video, and server voice channels.

## Why WebRTC (decided)

| Capability | WebRTC | Raw QUIC / Media over QUIC |
| --- | --- | --- |
| NAT traversal (ICE/STUN/TURN) | Built in | Must build or integrate separately |
| Congestion control, jitter buffer, loss recovery | Built in | Must build ourselves |
| Browser + Electron compatibility | Native | Partial / immature |
| Complexity | Heavier signaling (SDP) | Cleaner wire format |

We picked WebRTC because building congestion control, jitter buffers, and browser interop on raw QUIC would take months. On the server side, `str0m` gives us a small, sans-IO Rust SFU without pulling in media codecs.

## Shipped media pipeline (today)

### Audio sender (web and Electron)

```mermaid
flowchart LR
    M["Mic (getUserMedia)"] --> C["Browser AEC + AGC"] --> N["DeepFilterNet WASM\n(or RNNoise / gate)"] --> O["Opus 48 kHz mono\nFEC + DTX, 64 kbps"] --> W["WebRTC -> SFU"]
```

- Capture runs through `getUserMedia` (audio only; no camera capture yet).
- Noise suppression defaults to DeepFilterNet 3 in an AudioWorklet, with automatic fallback to RNNoise and then a noise gate.
- Input modes: Open mic, Voice activity (auto or manual threshold), or Push-to-talk (`F6` to `F10`, global on desktop).
- Optional screen-share audio rides a separate stereo Opus track without voice noise suppression.

### Audio receiver (web and Electron)

```mermaid
flowchart LR
    W["SFU -> WebRTC"] --> J["Jitter buffer + Opus decode"] --> M["Web Audio mixer\nper-person volume, mute,\nleveler, 5-band EQ, ducking"] --> S["Speakers"]
```

- Mixing runs on the receiver because each speaker arrives as a separate SFU track (`voice-<user>-<peer>` and `screen-<user>-<peer>`).
- Per-person volume (0% to 200%), local mute, adaptive voice leveling (-22 dB target), stream ducking, and 5-band per-friend EQ all run locally without affecting other listeners.

### Screen video pipeline

- Captured via `getDisplayMedia` (with an app-owned source picker in Electron; PipeWire enabled on Linux Wayland). The Windows app switches to its own Windows Graphics Capture code and falls back to `getDisplayMedia`.
- Encoded by Chromium's WebRTC stack at the [chosen quality](calls.md#stream-quality), from 1080p at 60 fps and 8 Mbps up to 1440p at 120 fps and 28 Mbps. It is forwarded through `services/media` with PLI/FIR keyframe pass-through.
- Viewers decode in Chromium and can zoom (1x to 8x) or point with the `laser` data channel.

## Reference bandwidth estimates

- Voice at 64 kbps: ~29 MB/hour per listener (~43 to 58 MB/hour at 96 to 128 kbps).
- 1080p60 screen share at ~8 Mbps: ~3.6 GB/hour per viewer (~125x voice).

## Planned transport and quality roadmap (not shipped)

| Scenario | Planned transport | Notes |
| --- | --- | --- |
| Trusted small group calls | Direct P2P (with TURN fallback) | Avoids SFU bandwidth limits. 1-on-1 calls [already do this](calls.md#peer-to-peer-11-calls), without TURN |
| Untrusted calls and server voice | SFU (`services/media`) | Hides IP addresses and scales to many viewers |
| Larger group streams | Simulcast / SVC | Let the SFU pick a lower layer per viewer when bandwidth is tight |

Open items for future work:

- TURN relay (`coturn`) with short-lived HMAC credentials from `services/api` for P2P and UDP-blocked clients.
- Camera video support and server voice channels.
- End-to-end media encryption (SFrame / Insertable Streams) for SFU-routed calls.
