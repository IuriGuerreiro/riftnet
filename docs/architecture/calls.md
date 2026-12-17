# Calls

## In plain terms

Calls let people in a 1-on-1 DM or a group DM (up to 5 members) talk and share their screen live.

Today, every call passes through our **media server (SFU)**. Your app sends your voice and screen to the media server once, and the server forwards copies to the other people in the call without re-encoding them. Routing through the server hides IP addresses from other callers and works reliably on both the web app and the Electron desktop app.

What calls can do today:

- **Voice:** 48 kHz Opus audio with DeepFilterNet noise suppression (falling back to RNNoise or a noise gate), open mic, voice activation, or push-to-talk, plus per-person volume, mute, voice leveling, stream ducking, and 5-band EQ on the receiver.
- **Screen sharing:** Up to 1080p at 60 fps (8 Mbps cap) with optional stereo screen audio, local rolling video clips (15s/30s/60s), viewer zoom (1x to 8x), and a shared laser pointer.
- **Share Play:** On Windows and Linux X11 desktop builds, a host sharing a whole monitor can approve a viewer to control their keyboard and mouse, with an emergency `Ctrl+Shift+F12` revoke hotkey.
- **Join friend call:** Friends can join an active call directly from your game/stream activity card if they are members of that conversation.

What is not shipped yet:

- Direct peer-to-peer calls (planned for trusted users who want higher quality or lower server cost).
- 120 fps streams or user-selectable resolution/FPS presets.
- Camera video calls, server voice channels, call history, and TURN relays for UDP-blocked networks.

## Technical architecture

### Key terms

- **SFU (Selective Forwarding Unit):** A server that receives media tracks from each participant and forwards the packets to the other participants without decoding video or audio.
- **Signaling:** Control messages exchanged over the API WebSocket before and during a call (ring, accept, decline, join, screen share state, Share Play approval).
- **SDP offer/answer:** Session description text exchanged between client and SFU to negotiate codecs, tracks, and DTLS keys.
- **ICE:** Connectivity checks that find a working UDP path between the client and the SFU.
- **Sans-IO:** A library style (`str0m`) that does no networking itself; our Tokio UDP loop feeds packets and timers in and sends packets out.

### Components

| Component | Runs in | Responsibility |
| --- | --- | --- |
| `services/api` | Axum + WebSocket | Call state (`MemoryCallStore`), ringing, accept/decline, membership and block checks, relaying SDP between client and SFU, Share Play authorization. |
| NATS | Between `api` and `media` | `media.join`, `media.leave`, `media.route` (Share Play), and `media.event` notices (`PEER_GONE`, `ROUTE_FAILED`). Also fans out call pushes to connected API sockets. |
| `services/media` | Dedicated process, public UDP (`:7110`) | One `str0m` `Rtc` instance per participant. Forwards audio, screen video, laser pointer, and Share Play data channels inside a room. |
| Web and Electron clients | Chromium / browser WebRTC | `RTCPeerConnection`, `getUserMedia` (audio only), `getDisplayMedia` (screen + optional stereo audio), Web Audio mixer, DeepFilterNet WASM. |

- Call signaling state lives in memory inside `services/api`, and media room state lives in memory inside `services/media`. Neither is persisted across restarts yet (single API and single SFU process assumption).

### Network (UDP, ICE, STUN/TURN)

- `services/media` binds a reachable UDP address (`MEDIA_IP`, `MEDIA_PORT`, default `7110`) and runs **full ICE** (ICE-lite had packet-drop issues on multi-interface Docker hosts).
- Clients create `new RTCPeerConnection()` with no STUN or TURN servers configured today because the SFU provides its own candidate directly in the SDP answer.
- Networks that block UDP cannot connect until ICE-TCP or a TURN relay (`coturn`) is added.

### Call flow

```mermaid
sequenceDiagram
    participant A as Caller
    participant API as api (WS)
    participant S as media (SFU)
    participant B as Callee
    A->>API: CallStart {conversation_id}
    API-->>A: CallResult {call}
    API-->>B: CallIncoming {call} (push via NATS)
    B->>API: CallAccept {call_id}
    A->>API: CallJoin {call_id, sdp_offer}
    API->>S: MediaJoin (NATS request)
    S-->>API: MediaJoinReply {peer_id, sdp_answer}
    API-->>A: CallJoined {call, sdp_answer}
    B->>API: CallJoin {call_id, sdp_offer}
    API-->>B: CallJoined {call, sdp_answer}
    A-)S: ICE + DTLS + Opus / screen video over UDP
    S-)B: forwards A's media (and renegotiates per-peer audio tracks)
    A->>API: CallLeave
    API-->>B: CallEnded {reason}
```

1. **Ring:** Caller sends `CallStart`. API checks conversation membership and blocks, creates the call, and pushes `CallIncoming` to other members' devices. If nobody answers in 30 seconds, the call ends with `missed`.
2. **Accept or decline:** Accepting moves the call to `active`. Joining directly also counts as accepting.
3. **Join:** Each participant creates an SDP offer with audio and a sendrecv video slot and sends `CallJoin` (or `JoinFriendCall` from an activity card). API checks permissions, requests a peer from `services/media` over NATS, and returns `CallJoined` with the SDP answer.
4. **Per-peer audio renegotiation:** The SFU opens an `audio` WebRTC data channel to renegotiate individual `voice-<user>-<peer>` and `screen-<user>-<peer>` receive tracks as people join or leave, enabling group DM audio and per-person mixing without extra API round trips.
5. **Screen sharing:** The client fills its existing video slot via `replaceTrack` (up to 1920x1080, 60 fps, 8 Mbps) and sends `CallScreenShare` so viewers know who is sharing and whether laser pointers or Share Play are enabled. The SFU forwards video packets and PLI/FIR keyframe requests.
6. **Leave or timeout:** `CallLeave`, a dropped WebSocket, or 15 seconds of media silence removes the participant. After a call has been active, it ends when fewer than two participants remain.

### Signaling protocol

Client <-> API frames live in `proto/v1/calls.proto` and `proto/v1/envelope.proto` (Envelope fields 100 to 139 are reserved for calls):

| Envelope field | Message | Direction |
| --- | --- | --- |
| 34 | `JoinFriendCall {friend_id, sdp_offer}` | request -> `CallJoined` (from friend activity) |
| 100 | `CallStart {conversation_id}` | request -> `CallResult` |
| 101 | `CallAccept {call_id}` | request -> `CallResult` |
| 102 | `CallDecline {call_id}` | request -> `CallResult` |
| 103 | `CallJoin {call_id, sdp_offer}` | request -> `CallJoined` |
| 104 | `CallScreenShare {call_id, sharing, controllable, laser}` | request -> `CallResult` |
| 105 | `CallLeave {call_id}` | request -> `CallResult` |
| 106 | `CallControl {call_id, action, user_id, request_id}` | request -> `CallResult` (Share Play) |
| 120 | `CallResult {call}` | reply |
| 121 | `CallJoined {call, sdp_answer}` | reply |
| 130 | `CallIncoming {call}` | push |
| 131 | `CallUpdated {call}` | push |
| 133 | `CallEnded {call_id, conversation_id, reason}` | push (`hangup`, `declined`, `missed`) |

API <-> media NATS messages live in `proto/v1/media.proto`: `media.join`, `media.leave`, `media.route`, and `media.event`.

Rules enforced in `services/api/src/features/calls/service.rs`:

- One active call per conversation (`CallStart` on a busy conversation returns the existing call).
- One audio session per user (a second device receives `already_in_call`).
- Closing a WebSocket removes only that socket's participation.
- `missed` and `declined` only end calls still in the `ringing` state.

### Data channels (laser pointer and Share Play)

- **Laser pointer (`laser`):** Unordered/lossy WebRTC data channel carrying 13-byte coordinate packets, rate-limited by the SFU to 90 msg/s (burst 120), active only when the sharer enables `laser`.
- **Share Play (`input` and `input-move`):**
  - At most one controller per call, bound to the viewer's connection/peer and the host's sharing connection/peer/share instance.
  - Each request has a unique `request_id`; approval generates a unique `grant_id` that can arm once on the host.
  - The API instructs the SFU to install a single route (`media.route`) with a monotonic revision. The SFU validates the 8-byte big-endian `grant_id` prefix on viewer packets, tags relayed packets with `(user_id, grant_id)`, enforces 256 bytes max and 200 msg/s (burst 400), and breaks the route on overflow or write failure (`ROUTE_FAILED`).
  - During an active grant, only the host's video is forwarded.
  - On the host (`libs/share-play` via `client/native`), approval requires a local click on a full-monitor Electron share on Windows or Linux X11 and a registered `Ctrl+Shift+F12` revoke hotkey. A 2-second lease is refreshed by 500 ms viewer pings; expiry, queue overflow (256 cap), or transport loss revokes control and releases all held keys.

### Audio pipeline details

- Opus at 48 kHz, 20 ms frames, mono for voice (target 64 kbps, in-band FEC and DTX enabled), stereo for screen audio.
- Noise suppression: DeepFilterNet 3 WebAssembly in an AudioWorklet (48 kHz, 480-sample frames), falling back to RNNoise, then a noise gate.
- Receiver Web Audio graph: per-participant gain (0% to 200%), mute, adaptive voice leveler (-22 dB target, +/-12 dB), stream ducking, and 5-band biquad EQ (100 Hz, 400 Hz, 1.5 kHz, 4 kHz, 10 kHz).

## How to run

```sh
cargo run -p media                  # set MEDIA_IP=<ip> for cross-device calls; UDP :7110
cargo run -p api
scripts/smoke-calls.sh              # end-to-end check (requires client dev server on :7104)
```

For a standalone SFU loopback test with `media` running, use `cargo run -p media --example fake_call -- 2 10`.

## Risks and open work

1. **UDP-blocked networks:** Users behind strict firewalls need ICE-TCP or TURN (`coturn`).
2. **Single-process call state:** Scaling beyond one API and one SFU requires moving `CallStore` to Redis and adding SFU selection.
3. **No end-to-end media encryption:** Because the SFU terminates DTLS-SRTP today, media is encrypted in transit to the server rather than end-to-end (SFrame/Insertable Streams or P2P would change this).
4. **Historical spikes:** Early Tauri/`libwebrtc` native capture spikes (`e632626`) and the initial audio spike (`7e874e8`) live in git history; the shipped desktop client uses Electron/Chromium WebRTC instead.
