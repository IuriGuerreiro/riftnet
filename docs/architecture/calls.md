# Calls (design)

Status: **1:1 audio works** (Nov 2026): api signaling + `services/media` SFU + test UI.
Not yet: 3+ people, call history, TURN, desktop (libwebrtc), video.
Builds on [voice-video.md](voice-video.md) (media pipelines) and [protocol.md](protocol.md) (Envelope).
This doc covers: which SFU, how signaling works, the call flow, new messages, and the first spike.

## Words used here

- **SFU** (Selective Forwarding Unit): server that receives each person's media and forwards it to the others. It never decodes.
- **Signaling:** the setup chat before media flows (ring, accept, "here is how to reach me"). Rides our WebSocket.
- **SDP offer/answer:** a text blob each side sends: "I can do Opus, here are my keys". One side offers, the other answers.
- **ICE candidate:** an address (IP:port) where a side might be reachable. Both sides try pairs until one works.
- **STUN:** "what is my public IP?" service. **TURN:** a relay when no direct path works.
- **ICE-lite:** a simple ICE mode for servers with a public IP. They only answer, never probe.
- **Sans-IO:** a library that does no networking itself. You feed it packets and time; it hands back packets to send.

## 1. SFU choice

| Option | What it is | Verdict |
| --- | --- | --- |
| **str0m** (0.21) | Sans-IO WebRTC in Rust. Sync, no threads. Used by others for SFUs (e.g. `oxpulse-sfu-kit`). | **Pick.** Small, fits our Rust stack, we control the loop. |
| webrtc-rs `sfu` (0.20 rc) | New sans-IO SFU crate, July 2026. | Watch. Still a release candidate. Plan B. |
| LiveKit server (Go) | Full SFU + rooms + TURN, battle tested. | Fastest to a demo, but a second language and its own signaling. Plan C if str0m fails the gate. |
| mediasoup (C++/Node) | Mature SFU library. | No. Node control layer, not our stack. |

Why str0m: we need little (forward Opus, later forward video layers). Sans-IO means we write the UDP loop with tokio ourselves. That is more code, but easy to test and to observe (OTel spans per peer).

## 2. What runs where

| Piece | Runs in | Job |
| --- | --- | --- |
| `api` (existing) | axum + WS | Ring, accept, decline. Relays SDP between client and SFU. Checks who may join. |
| NATS (existing) | between servers | `api` ↔ `sfu` messages: `sfu.<id>.join`, `sfu.<id>.leave`. Ring pushes to the callee's api server. |
| **`sfu`** (new binary) | own process, public IP, UDP | One str0m `Rtc` per participant. Forwards RTP inside a room. |
| Postgres | — | Call log later (who, when, how long). Not needed for the spike. |
| Desktop client | Electron renderer | Chromium WebRTC, same code as web: mic, AEC, Opus, playback, `getDisplayMedia`. |
| Web client | browser | `RTCPeerConnection` + `getUserMedia`. Browser does Opus, AEC, playback. |

- Call state (ringing, who is in) lives **in memory in the SFU** for the MVP. Lost on restart; clients just rejoin.
- One SFU process is enough for the MVP. Many SFUs later: `api` picks one per call and stores `call_id → sfu_id`.

## 3. Network: STUN / TURN

- The SFU has a public IP, so clients need no STUN to reach it. It answers STUN itself for peer-to-peer calls (8c).
- **Use full ICE, not ICE-lite**, for now. The spike broke with lite on a machine with Docker bridges: Chrome sent media from `192.168.192.1`, str0m-lite had picked `192.168.1.88`, so ~97% of packets were dropped. Full ICE fixed it. Revisit lite in production (public IP, one interface).
- UDP blocked (corporate wifi): ~a few % of users. Fix later with **ICE over TCP/443** on the SFU or a **coturn** in front. Not in the spike.
- Peer-to-peer needs no coturn: calls that can't connect directly stay on the SFU.

## 4. Call flow

```mermaid
sequenceDiagram
    participant A as Caller
    participant API as api (WS)
    participant S as sfu
    participant B as Callee
    A->>API: call_start {conversation_id}
    API-->>A: call_started {call_id}
    API-->>B: call_incoming {call_id, from} (push, via NATS)
    B->>API: call_accept {call_id}
    A->>API: call_join {call_id, sdp_offer}
    API->>S: join (NATS request)
    S-->>API: sdp_answer
    API-->>A: call_joined {sdp_answer}
    B->>API: call_join {call_id, sdp_offer}
    API-->>B: call_joined {sdp_answer}
    A-)S: ICE + DTLS + Opus over UDP
    S-)B: forwards A's audio (and back)
    A->>API: call_leave → API-->>B: call_ended
```

Step by step:

1. **Ring.** A sends `call_start`. `api` creates `call_id`, pushes `call_incoming` to every device of B.
2. **Accept / decline.** First device of B to accept wins; others get `call_ended {reason: answered_elsewhere}`. No answer in 30 s → `missed`.
3. **Join.** Each client builds a PeerConnection, makes an SDP offer, sends `call_join`. `api` checks membership, asks the SFU, returns the answer.
4. **Media.** Client connects straight to the SFU over UDP. The SFU forwards each audio track to the other members.
5. **New tracks later** (screen share on/off): client sends a new offer with `call_renegotiate`. The SFU may also push `call_renegotiate` (someone joined).
6. **Leave / drop.** `call_leave`, or the WS dies, or the SFU sees no packets for 15 s → others get `participant_left`. Last one out ends the call.

Trickle ICE (sending candidates one by one) is not needed: the SFU puts its one candidate in the answer, and clients find the SFU without extra candidates. Add `ice_candidate` only for P2P later.

## 5. Protobuf messages

Client ↔ api: `proto/v1/calls.proto`. **Envelope fields 100–139 are reserved for calls.**

| Envelope field | Message | Direction |
| --- | --- | --- |
| 100 | `CallStart {conversation_id}` | request → `CallResult` (existing call if one is going) |
| 101 | `CallAccept {call_id}` | request → `CallResult` |
| 102 | `CallDecline {call_id}` | request → `CallResult` |
| 103 | `CallJoin {call_id, sdp_offer}` | request → `CallJoined {call, sdp_answer}` |
| 105 | `CallLeave {call_id}` | request → `CallResult` |
| 106 | `CallControl {call_id, action, user_id, request_id}` | Share Play request/grant/deny/revoke → `CallResult` |
| 108 | `CallP2p {call_id, action, request_id}` | Peer-to-peer request/accept/decline/stop → `CallResult` |
| 109 | `CallP2pSignal {call_id, request_id, attempt, kind, sdp}` | Direct link offer/answer → `CallResult`, pushed to the other side |
| 120 | `CallResult {call}` | reply |
| 121 | `CallJoined {call, sdp_answer}` | reply |
| 130 | `CallIncoming {call}` | push: ring |
| 131 | `CallUpdated {call}` | push: accepted, someone joined/left |
| 133 | `CallEnded {call_id, conversation_id, reason}` | push: `hangup`, `declined`, `missed` |

`Call` = `{id, conversation_id, caller_id, state (ringing/active), participant_ids}`. Plus `h264`: see [H.264](#h264).
Free for later: 104 (renegotiate, for 3+ people), 106 (mute status), 132.

api ↔ media (internal, NATS): `proto/v1/media.proto`.

| Subject | Message |
| --- | --- |
| `media.join` (request/reply) | `MediaJoin {room_id, sdp_offer}` → `MediaJoinReply {peer_id, sdp_answer, error}` |
| `media.leave` (publish) | `MediaLeave {peer_id}` |

Rules (in `features/calls/service.rs`):

- One live call per conversation. `call_start` on a busy one returns it.
- The callee joining counts as accepting. Nobody answers in 30 s → `missed`.
- The call ends when nobody is left to talk to (after it was answered, one person left = end).
- **One audio device per user** (checked atomically). A 2nd device gets `already_in_call`. Extra devices with roles (e.g. a screen-only tablet) come with issue #12.
- A socket closing removes **that socket's** participation (two tabs can share a device id).
- "Missed" / "declined" only end a call that is **still ringing**, checked in the same step as the removal (an accept at the same moment wins).
- Calls live **in memory in the api**: correct with one api server only. Several → move `CallStore` to Redis.

## How to run

```sh
cargo run -p media                  # MEDIA_IP=<tailscale ip> to call across devices; UDP port 7110
cargo run -p api                    # as usual
scripts/smoke-calls.sh              # end-to-end check (needs the client dev server on :7104)
```

## 6. Audio settings (Opus)

- 48 kHz, 20 ms frames, mono for voice.
- In-band **FEC on**, **DTX on** (send almost nothing in silence), target 64 kbps. Set via SDP `fmtp`: `useinbandfec=1;usedtx=1;maxaveragebitrate=64000`.
- Echo cancellation and auto gain: browser built-ins (`getUserMedia` constraints).
- Noise suppression: DeepFilterNet 3 (WebAssembly in an AudioWorklet, 48 kHz, 480-sample frames), falling back to RNNoise, then a noise gate. Same code on web and desktop.
- Speaking indicator: client-side audio level, or the RTP `audio-level` header extension read by the SFU (cheap, no decode).

## 7. Web vs desktop client

| | Web build | Tauri desktop |
| --- | --- | --- |
| WebRTC | browser | libwebrtc in Rust core (LiveKit crates, libwebrtc m144) |
| Mic / speakers | `getUserMedia` / `<audio>` | libwebrtc audio device module |
| Screen share | `getDisplayMedia`, usually ~30fps, browser picks codec | native capture + HW encode, 1080p60 |
| Risk | low | build size, C++ toolchain, Linux Wayland needs `glib-main-loop` feature |

The SFU doesn't care which client it talks to. A `Platform`/`MediaTransport` trait hides the difference in the app.

## 8. Later: 1080p60 screen share

**Web version: done (1:1).**

- Each device offers a second sendrecv slot for video at join. Sharing fills it with `replaceTrack`, so no renegotiation. Group calls will need real renegotiation.
- SFU forwards packets to the slot of the same kind (audio → audio, video → video). It passes keyframe requests (PLI/FIR) from viewers to the sharer.
- `call_screen_share` (envelope 104) tells the api who shares. `Call.sharing_user_ids` tells viewers when to show or hide the video. We can't infer this from the video itself: a static screen sends no frames.
- Tested with headless Chrome (fake animated 1080p canvas): 1920x1080 at 50–60 fps, 0 lost, panel closes ~150 ms after stop.

**Desktop gate spike: GO, with caveats** (Linux, AMD Vega iGPU, X11; also ran on Windows). The spike code is deleted; it is in git history at commit `e632626` (`spikes/desktop-gate`).

A small Rust program: LiveKit `libwebrtc` 0.4.0 → our api (login, call) → `services/media` → a browser viewer.

| | VA-API (hardware) | OpenH264 (software) |
|---|---|---|
| Sent | 1920x1080 @ 60 fps | 1280x720 (`limit=Cpu`) |
| App CPU (4 cores) | ~45% (capture + BGRA→I420) | 78–119% |
| Viewer | 1080p, 30–60 fps, 0 lost | 720p |

What we learned:
- **Build:** needs `libva-dev` (or hardware encode is silently left out) and clang ≥ 21 (`CC/CXX` → clang-22 on Debian 13). Link `gio/gobject/glib` ourselves (`build.rs`).
- **H.264 profile:** VA-API only serves `42e01f` / `4d0032`. Any other profile silently falls back to OpenH264. Offer exactly those.
- **Start bitrate:** set `set_bitrate(start 4 Mbps, min 1 Mbps)`. Otherwise a still screen keeps the estimate low and libwebrtc shrinks the picture.
- **CBR filler:** the crate's VA-API wrapper hard-codes `VA_RC_CBR`. The AMD encoder pads every frame with filler NALs up to the cap (~8 Mbps sent, ~2–4 Mbps real). str0m drops filler when it repacketizes, so viewers don't pay for it, but the sender's uplink does. It also likely triggers libwebrtc's frame dropper (fps 30–60). Fix: VBR in the wrapper (patch or upstream), or our own encoder via the crate's pre-encoded path.
- **SFU:** tick str0m again right away when its timeout is already due. Waiting ≥ 1 ms for the next UDP packet throttled outgoing video.

Windows: builds and sends after small changes (gate the GLib linking in `build.rs` to Linux, pick a Windows encoder instead of VA-API). The Tauri app's web screen share also works there.

Not done yet: native video *rendering* in Tauri, macOS (untested, no Mac), Wayland (PipeWire portal), zero-copy capture (DMA-BUF/NV12).



- Bitrate: ~6–8 Mbps H.264, ~4–5 Mbps AV1. Uplink must hold it, so add **simulcast** (e.g. 1080p60 + 720p30) and let the SFU pick per viewer.
- SFU needs: forward video, pick simulcast layer per viewer, react to **PLI/FIR** (viewer asks "send me a full frame"), pass **TWCC** feedback (bandwidth estimate). str0m supports these; we write the layer-picking logic.
- Desktop: native capture (DXGI / ScreenCaptureKit / PipeWire) → HW encoder → libwebrtc as a custom video source. This is the gate prototype.
- Contentful mode: set `contentHint = "detail"` / degradation preference "maintain-framerate" for games.

### H.264

Screen shares use H.264 on the graphics card when they can, and VP8 on the processor otherwise. `Call.h264` says which H.264 everyone in the call can play:

| Value | Who is in the call | Sender may use |
|---|---|---|
| `HIGH` | only apps that offer High (e.g. Chrome on Windows with a graphics card) | High or Main |
| `MAIN` | someone without High (e.g. Chrome on Linux) | Main |
| `NONE` | someone without both, or `H264=off` | VP8 only |

- The api reads this from each person's `call_join` offer and sends it with every `CallUpdated`. It covers peer-to-peer calls too, as both people joined through the server first.
- **Never use baseline H.264.** Chrome encodes it on the processor: 9 FPS at 3 Mbps, where the card holds 60.
- **Off switch:** set `H264=off` on the api and restart it. Use it for a licence problem or a driver bug.
- The media server accepts H.264 up to level 5.2 (4K60). str0m alone refuses anything above 3.1 (720p30).
- The app (`client/src/call/videoCodec.ts`, `streamTuner.ts`) asks Chrome whether the sender's card can encode the profile at 1080p60. If not, it sends VP8.
- **Chrome on Windows ends up on VP8.** Its default encoder there (D3D12) makes moving 3D pictures blocky and delays them by up to 0.5 s. Its name is only known once a stream runs, so the first stream starts with it and leaves within about half a second. Later streams skip it until the app reloads. The desktop app (Electron 39) uses Media Foundation instead, which is fine. Check this again when Electron is updated.
- It switches format during a stream, without a new offer, when someone joins or leaves who plays less or more.
- It goes back to VP8 for the rest of that stream if Chrome moves H.264 to the processor for 1 s, or sends no frames for 3 s on a working link.

## 8b. Share Play (remote control, v1)

A viewer drives the sharer's keyboard and mouse. Windows and X11 hosts only (Wayland: issue #56).

- **State** (api, `Call.control`): one control per call. A request binds the viewer's joined connection and media peer, and the host's sharing connection, media peer and share instance (`share_id`). Each request gets a fresh `request_id`; only that sharing connection may grant or deny, and it must name that `request_id`. Each grant gets a fresh `grant_id`. Either user may revoke. `Call::settle_control` drops it when any bound piece changes.
- **Who can be controlled:** `CallScreenShare.controllable`: the desktop app on a supported OS, sharing a whole monitor.
- **Input path:** data channels `input` (reliable, ordered: keys, clicks with position, wheel with position, ping) and `input-move` (lossy, pointer moves only: the SFU and the host drop anything else there). The api tells the SFU the one allowed route (`media.route`: controller peer → host peer, `grant_id`). Route installs and clears carry a per-call revision assigned under the store lock; older revisions are ignored. The SFU never reopens a grant it closed. Viewer packets begin with their originating grant id (8 bytes, big endian), which the SFU validates before relaying. During a grant, only the host peer supplies forwarded video. The SFU validates ordered, fully reliable delivery for `input` and rejects duplicate input channels. The SFU drops all other input and tags each relayed message with the sender's user id and the grant id (8 bytes each, big endian). It also enforces 256 bytes per message and 200 msg/s (burst 400). A reliable message that is too big, over the rate, or not written (str0m `Err` or `Ok(false)`) breaks the route.
- **SFU → api** (`media.event`): `PEER_GONE` (a peer dropped on its own) removes that participant; `ROUTE_FAILED` (with its `grant_id`) clears control only if that grant is still the current one. Both push `CallUpdated`, so the host releases input.
- **Host** (`libs/share-play`, via the `client/native` addon):
  - Approve needs a local click on the sharing desktop, with the shared monitor picked there. It is refused unless the revoke hotkey (Ctrl+Shift+F12) registered.
  - The native worker (input thread and system mouse hook) starts on approval and stops on release, or after 30 s if the approval never arms. If the OS refuses to release a held key, the stopped worker keeps retrying and a new session can't start until it finishes.
  - Each `grant_id` arms once and consumes the approval of that exact `request_id`, so a stale update or a replacement request can't use it.
  - Input is applied only if its tag names the armed controller and grant, so input queued under an old grant is dropped.
  - One input thread runs control messages before queued input. The input queue is bounded at 256; overflow revokes.
  - A 2 s lease is renewed by viewer pings every 500 ms. It also ends on transport loss.
  - Strict key allowlist. Delete is always blocked. Linux also blocks Backspace and F-keys regardless of modifiers held locally. Other platforms block those keys while remote Ctrl+Alt are held. Failed native releases revoke control, remain tracked for retry, and prevent rearming until cleanup succeeds. Clicks and wheel only land after the OS confirms the cursor is at their position; if it can't say, they are refused.

## 8c. Peer-to-peer (1:1 calls)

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
- A stream starts at about 360p. It goes to about 720p once Chrome measures 2.5 Mbps, and to full size at 5 Mbps. It also grows one step when the picture is easy to encode, and goes to full size when the screen stops changing. It checks four times a second.
- On a slower link, a busy picture stays small and smooth.
- It shrinks to 720p or 360p when less than a third of the captured frames get sent for 1.5 s at the lowest quality. It then waits 5 s before growing, doubling up to 20 s if it keeps happening.
- **H.264 needs its own rules.** A card keeps sending 60 FPS on a slow link and blurs the picture or queues packets instead. So it shrinks after 2.5 s of blur on a link too slow for the current size, or of packets waiting 150 ms or more. Some Intel cards hide the blur, hence the second check.
- A new card encoder makes its first frames several times too big. At 1080p that froze the picture for 1–2 s, so H.264 always starts at 360p, also when a stream switches to it, and stays 1 s at each size.
- **Capture speed on Windows 11:** Windows makes the timers of a hidden app less precise. With Riftnet behind a game, capture fell to 32 FPS, with or without encoding. The desktop app turns this off at the first share (`keepTimersPrecise` in `client/native/src/timers.rs`), which gave 54–56 FPS in the same test. Browsers can't do this.
- Changing link starts small again, because the other link's speed is unknown. Changing microphone doesn't.

## 9. Risks / open questions

1. **libwebrtc in Tauri** is heavy (prebuilt C++ binaries, big app). Must work on Windows, macOS, Linux.
2. **str0m SFU logic is ours**: rooms, layer switching, bandwidth. More work than LiveKit. Keep LiveKit as plan C.
3. **UDP-blocked users** can't call until ICE-TCP or TURN exists.
4. **Hardware encode into libwebrtc** at 60fps is unproven (the gate).
5. **SFU scaling**: one process now. Later needs SFU selection and cascading.
6. **E2E for calls** (SFrame / insertable streams) not in MVP. Without it, our SFU decrypts SRTP, so it could read the media.
7. Ring on many devices + glare (both call at once): pick "join the existing call" rule.

## 10. Completed spikes

The audio spike became `services/media` and the API call features; its deleted prototype is in git history at `7e874e8`. The desktop gate prototype is at `e632626`; see the results in [section 8](#8-later-1080p60-screen-share).

## Sources

- str0m: https://docs.rs/crate/str0m/latest
- webrtc-rs SFU announcement (Jul 2026): https://webrtc.rs/blog/2026/07/13/announcing-sfu-v0.20.0-rc.3
- str0m SFU kit: https://docs.rs/crate/oxpulse-sfu-kit/latest
- LiveKit Rust SDK releases (m144, Wayland feature): https://releases.sh/livekit/livekit-rust-sdks/highlights
