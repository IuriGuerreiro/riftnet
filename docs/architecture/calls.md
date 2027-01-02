# Calls

## In plain terms

Calls let people in a 1-on-1 DM or a group DM (up to 5 members) talk and share their screen live.

By default, every call passes through our **media server (SFU)**. Your app sends your voice and screen to the media server once, and the server forwards copies to the other people in the call without re-encoding them. Routing through the server hides IP addresses from other callers and works reliably on both the web app and the Electron desktop app. In a 1:1 call, both people can agree to switch to a direct **peer-to-peer** link instead.

What calls can do today:

- **Voice:** 48 kHz Opus audio with DeepFilterNet noise suppression (falling back to RNNoise or a noise gate), open mic, voice activation, or push-to-talk, plus per-person volume, mute, voice leveling, stream ducking, and 5-band EQ on the receiver.
- **Screen sharing:** 1080p or 1440p at 60 fps, or 120 fps as an experiment, with optional stereo screen audio, local rolling video clips (15s/30s/60s), viewer zoom (1x to 8x), and a shared laser pointer.
- **Share Play:** On Windows and Linux X11 desktop builds, a host sharing a whole monitor can approve a viewer to control their keyboard and mouse, with an emergency `Ctrl+Shift+F12` revoke hotkey.
- **Watch Together:** Everyone in the call watches the same YouTube video, Twitch stream or video, or Kick stream, kept in sync. It can't run at the same time as a screen share.
- **Peer-to-peer:** 1:1 calls can move voice and screen to a direct link once both people agree, with a connection panel and a network test.
- **Join friend call:** Friends can join an active call directly from your game/stream activity card if they are members of that conversation.

What is not shipped yet:

- Camera video calls, server voice channels, call history, and TURN relays for UDP-blocked networks.

## Technical architecture

### Key terms

- **SFU (Selective Forwarding Unit):** A server that receives media tracks from each participant and forwards the packets to the other participants without decoding video or audio.
- **Signaling:** Control messages exchanged over the API WebSocket before and during a call (ring, accept, decline, join, screen share state, Share Play approval).
- **SDP offer/answer:** Session description text exchanged between client and SFU to negotiate codecs, tracks, and DTLS keys.
- **ICE:** Connectivity checks that find a working UDP path between the client and the SFU.
- **Sans-IO:** A library style (`str0m`) that does no networking itself; our own UDP loop, on its own thread, feeds packets and timers in and sends packets out.

### Components

| Component | Runs in | Responsibility |
| --- | --- | --- |
| `services/api` | Axum + WebSocket | Call state (`CallStore`), ringing, accept/decline, membership and block checks, relaying SDP between client and SFU, Share Play authorization. |
| NATS | Between `api` and `media` | `media.join`, `media.leave`, `media.route` (Share Play), and `media.event` notices (`PEER_GONE`, `ROUTE_FAILED`). Also fans out call pushes to connected API sockets. |
| `services/media` | Dedicated process, public UDP (`:7110`) | One `str0m` `Rtc` instance per participant. Forwards audio, screen video, laser pointer, and Share Play data channels inside a room. |
| Web and Electron clients | Chromium / browser WebRTC | `RTCPeerConnection`, `getUserMedia` (audio only), `getDisplayMedia` (screen + optional stereo audio), Web Audio mixer, DeepFilterNet WASM. |

- Call signaling state lives in memory inside `services/api`, and media room state lives in memory inside `services/media`. Neither is persisted across restarts yet (single API and single SFU process assumption).

### Network (UDP, ICE, STUN/TURN)

- `services/media` binds a reachable UDP address (`MEDIA_IP`, `MEDIA_PORT`, default `7110`) and runs **full ICE** (ICE-lite had packet-drop issues on multi-interface Docker hosts).
- Clients create `new RTCPeerConnection()` with no STUN or TURN servers for the SFU link, because the SFU provides its own candidate directly in the SDP answer. The SFU also answers STUN for peer-to-peer links (see below).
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
4. **Per-peer audio renegotiation:** The client opens a `call-audio-v1` WebRTC data channel. The SFU uses it to renegotiate individual `voice-<user>-<peer>` and `screen-<user>-<peer>` receive tracks as people join or leave, enabling group DM audio and per-person mixing without extra API round trips.
5. **Screen sharing:** The client fills its existing video slot via `replaceTrack` at the chosen quality and sends `CallScreenShare` so viewers know who is sharing and whether laser pointers or Share Play are enabled. The SFU forwards video packets and PLI/FIR keyframe requests.
6. **Leave or timeout:** `CallLeave`, a dropped WebSocket, or 15 seconds of media silence removes the participant. After a call has been active, it ends when fewer than two people remain. Bots don't count.
7. **Bots:** Someone in the call sends `CallAddBot` for a bot they own. The bot becomes a guest of the call (`Call.bots`), not a member of the conversation, so it only gets call pushes. It receives `CallIncoming`, again on every sign-in while the call lasts, and may send `CallJoin` and `CallLeave`. Guests never answer a ringing call, lower the video codec, or keep a call alive. `CallRemoveBot` works for anyone in the call. The bot SDK connects with [werift](https://github.com/shinyoshiaki/werift-webrtc) and copies the codec lines of rejected audio sections into its answers, because str0m refuses an answer without them.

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
| 107 | `CallWatch {call_id, action, video_id, position_ms}` | request -> `CallResult` (Watch Together) |
| 108 | `CallP2p {call_id, action, request_id}` | request -> `CallResult` (peer-to-peer request/accept/decline/stop) |
| 109 | `CallP2pSignal {call_id, request_id, attempt, kind, sdp}` | request -> `CallResult`, pushed to the other side (direct link offer/answer) |
| 120 | `CallResult {call}` | reply |
| 121 | `CallJoined {call, sdp_answer}` | reply |
| 130 | `CallIncoming {call}` | push |
| 131 | `CallUpdated {call}` | push |
| 133 | `CallEnded {call_id, conversation_id, reason}` | push (`hangup`, `declined`, `missed`) |

`Call` also carries `h264`: see [H.264](#h264).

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

### Stream quality

People pick a quality in the call or in their settings. Changing it updates the running share (`client/src/call/streamQuality.ts`, `changeQuality` in `client/src/stores/calls.ts`):

| Quality | Bitrate limit | Needs H.264 on the graphics card |
|---|---|---|
| 1080p, 60 fps (default) | 8 Mbps | Windows app only |
| 1440p, 60 fps | 14 Mbps | yes |
| 1080p, 120 fps (experimental) | 16 Mbps | yes |
| 1440p, 120 fps (experimental) | 28 Mbps | yes |

The share keeps running during a change. The Windows app resizes its own capture. Elsewhere Chromium does it, but it can't raise a capture while a clone of its track is live, so the preview and clip clones are replaced first and a clip buffer starts over. If the new quality fails, the share goes back to the previous one.

### H.264

Screen shares use H.264 on the graphics card when they can. In browsers and the Linux app, a 1080p 60 fps share falls back to VP8 on the processor. The Windows app and every higher quality never fall back: without H.264 on the graphics card, the share doesn't start, or stops with an error. The Windows app also needs a graphics card that can decode H.264 to show someone else's screen. `Call.h264` says which H.264 everyone in the call can play:

| Value | Who is in the call | Sender may use |
|---|---|---|
| `HIGH` | only apps that offer High (e.g. Chrome on Windows with a graphics card) | High or Main |
| `MAIN` | someone without High (e.g. Chrome on Linux) | Main |
| `NONE` | someone without both, or `H264=off` | VP8 only |

- The api reads this from each person's `call_join` offer and sends it with every `CallUpdated`. It covers peer-to-peer calls too, as both people joined through the server first.
- **Never use baseline H.264.** Chrome encodes it on the processor: 9 FPS at 3 Mbps, where the card holds 60.
- **Off switch:** set `H264=off` on the api and restart it. Use it for a licence problem or a driver bug.
- The media server accepts H.264 up to level 5.2 (4K60). str0m alone refuses anything above 3.1 (720p30).
- The app (`client/src/call/videoCodec.ts`, `streamTuner.ts`) asks Chrome whether the sender's card can encode the profile at the chosen quality. If not, it sends VP8 where that is allowed.
- **Chrome on Windows ends up on VP8.** Its default encoder there (D3D12) makes moving 3D pictures blocky and delays them by up to 0.5 s. Its name is only known once a stream runs, so the first stream starts with it and leaves within about half a second. Later streams skip it until the app reloads. The desktop app turns that encoder off and uses Media Foundation instead. Check this again when Electron is updated.
- **The Linux app encodes on the graphics card through VA-API.** `client/electron/main.mjs` turns on Chromium's encoder, which is off by default on Linux. Without a working VA-API driver (common with NVIDIA), 1080p 60 fps uses VP8 and higher qualities are refused.
  - Some drivers (seen on AMD Raven Ridge) put a keyframe's picture before its headers. Graphics card decoders on Windows and Linux then show a black screen. `client/src/call/headersFirstWorker.ts` puts the headers first on every video sender. Keep it as long as the encoder is on.
  - `ForceSoftwareForLowResolutions` is off here too. Streams start small, and Chromium would otherwise start them on the processor, which makes the app give up on the card.
- **The Windows desktop app captures the screen itself** (`client/native/src/capture.rs`). Chromium's capture leaves Windows' 16 ms capture interval in place, which caps the frame rate. Frames go to the page as shared GPU textures. If it can't start, Chromium's capture is used.
  - A screen bigger than the chosen quality is shrunk on the graphics card before it leaves the capture code. A 4K screen shared at 1080p then moves a quarter of the pixels through every later step. If the card can't do it, the full size is sent on as before.
  - `applyConstraints` always fails on this kind of track. Use `slowCopy` in `nativeCapture.ts` for a copy at a lower frame rate (own preview at 15 FPS, clips at 30 FPS).
- It switches format during a stream, without a new offer, when someone joins or leaves who plays less or more.
- Where VP8 is allowed, it goes back to it for the rest of that stream if Chrome moves H.264 to the processor for 1 s, or sends no frames for 3 s on a working link.

### Only stream when someone watches

A `watch` data channel to the media server saves the work nobody sees (`client/src/call/streamWatch.ts`, `WatchState` in `services/media/src/sfu.rs`):

- Viewers send `1` while the stream is on their screen, and `0` after 3 s without it (preview closed, Riftnet minimised or covered, another browser tab). Picture-in-picture counts as watching.
- The server stops sending video to people who don't watch, so they don't decode it. When they come back it asks for a keyframe and waits for it, because decoding from the middle shows garbage.
- The server tells each person `1` or `0`: does anyone else watch? On `0` the sharer stops encoding, and the Windows app captures at 30 FPS at most. On `1` it starts again, small as always.
- This covers peer-to-peer calls too, as the server link stays open.
- Voice and screen audio never stop. Older apps and servers don't use the channel and count as watching.

### Peer-to-peer (1:1 calls)

Both people must agree before either learns the other's IP address. Then voice, screen and screen audio move to a direct WebRTC link. The SFU link stays open.

- **State** (api, `Call.p2p`): one request per call, with a fresh `request_id`. Answers must name it, so a late answer can't accept a newer request.
- **Who:** direct calls with both people joined. Only the connection that is in the call may ask or answer.
- Asking while the other person's request is open counts as accepting it.
- Either side can stop it. It also clears when either media peer changes or leaves.
- **Always allow** is stored on the device, per account and friend (`p2p-trust`). The client then accepts or asks without the pop-up. The api still needs both answers.

**Direct link** (`client/src/call/directLink.ts`):

- The person who asked sends the offer. `CallP2pSignal` (envelope 109) carries offer and answer. The api relays it only to the other participant, and only while the agreement with that `request_id` stands. It is never logged.
- Addresses are collected before sending, so there is no trickle ICE. Collecting stops 500 ms after the last address once a public one is known, or after 4 s. Stopping at the first public address breaks computers with several adapters: it may belong to one that can't reach the other person. Media sections have a fixed order: voice, screen, screen audio.
- **STUN:** the media server answers plain binding requests on its own UDP port, so no third party sees users' addresses. There is no TURN. If no direct path works, the call stays on the SFU.
- **One sender at a time:** `routeMedia` puts our tracks on the live link and clears the other. Both links play on the receiving side, so voice needs no handover. A `link` data channel tells the viewer which video to show.
- **Fallback:** each side sends a message every 500 ms. After 2.5 s of silence, media goes back to the SFU. The offerer makes a new offer if there is no connection 10 s after the answer, and both stop after 40 s.
- **Windows Firewall** (`client/electron/firewall.mjs`): some networks, such as phone hotspots, make the other person's packets arrive from an unexpected port. Windows drops those unless a rule allows Riftnet. It shows its own prompt at the first call, but adds block rules right away, so ignoring the prompt leaves Riftnet blocked. When a direct link fails and Windows blocks Riftnet, the desktop app offers **Fix it**. That opens the Windows admin prompt, turns off Riftnet's own UDP block rules and allows incoming UDP for Riftnet only. Then it asks for the direct link again. Uninstalling Riftnet leaves the rule behind.
- Share Play input and the laser pointer stay on the SFU link, so their checks don't change.

**Network test** (`client/src/call/networkTest.ts`), over the direct link only:

- One side leads. Steps and results go over a `test` data channel, so the api never sees them. If both start together, the side that made the link's offer leads.
- It stops after 25 s, or as soon as someone shares their screen.
- **Delay and loss:** 200 small packets over 2 s, echoed by the other side.
- **Speed:** each side in turn sends up to 50 Mbps for about 2 s. One data channel slows down hard after any loss, so the test opens 4 temporary connections and scores the best 300 ms.
- WebRTC's own speed estimate isn't used: it was still at about 7 Mbps after 6 s on a fast local link.

**Stream size** (`client/src/call/streamSize.ts`, applied by `streamTuner.ts`), on both the direct link and the SFU link:

- Chrome starts each stream at about 0.5 Mbps. A 1080p picture is too big for that, so it dropped to 2–7 fps for several seconds.
- A stream starts at about 360p. It goes to about 720p once Chrome measures 2.5 Mbps, 1080p at 5 Mbps, and 1440p at 9 Mbps. At 120 fps it needs double. It also grows one step when the picture is easy to encode, and goes to full size when the screen stops changing. It checks four times a second.
- On a slower link, a busy picture stays small and smooth.
- It shrinks one step, or straight to 360p on a very slow link, when less than a third of the captured frames get sent for 1.5 s at the lowest quality. It then waits 5 s before growing, doubling up to 20 s if it keeps happening.
- **H.264 needs its own rules.** A card keeps sending 60 FPS on a slow link and blurs the picture or queues packets instead. So it shrinks after 2.5 s of blur on a link too slow for the current size, or of packets waiting 150 ms or more. Some Intel cards hide the blur, hence the second check.
- A new card encoder makes its first frames several times too big. At 1080p that froze the picture for 1–2 s, so H.264 always starts at 360p, also when a stream switches to it, and stays 1 s at each size.
- **Capture speed on Windows 11:** Windows makes the timers of a hidden app less precise. With Riftnet behind a game, capture fell to 32 FPS, with or without encoding. The desktop app turns this off while you share (`set_capture_timing` in `client/native/src/timers.rs`), which gave 54–56 FPS in the same test. Browsers can't do this.
- Changing link starts small again, because the other link's speed is unknown. Changing microphone doesn't.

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
3. **No end-to-end media encryption:** Because the SFU terminates DTLS-SRTP today, media is encrypted in transit to the server rather than end-to-end (SFrame/Insertable Streams would change this; peer-to-peer links skip the server for media).
4. **Historical spikes:** Early Tauri/`libwebrtc` native capture spikes (`e632626`) and the initial audio spike (`7e874e8`) live in git history; the shipped desktop client uses Electron/Chromium WebRTC instead.
