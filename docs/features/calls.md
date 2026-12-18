# Calls and screen sharing

## How it works

You can start a voice call in any 1-on-1 DM or group DM (up to 5 people). Right now, all calls route through our media server (an SFU). That keeps IP addresses private and works without extra router setup, while letting everyone talk and watch a shared screen in the browser or desktop app.

What is supported today:

- **Voice calls:** Clear 48 kHz Opus voice with built-in noise suppression, open mic, voice activation, or push-to-talk.
- **Screen sharing:** Share a window or monitor at up to 1080p and 60 fps (up to 8 Mbps), with optional stereo screen audio.
- **Coaching tools:** Viewers can zoom into a shared screen (1x to 8x) and draw a live laser dot when the host enables pointers. Hosts on Windows or Linux X11 desktop builds can also grant temporary remote control through [Share Play](desktop.md#share-play).
- **Local clips:** While sharing your screen, you can keep a rolling 15, 30, or 60 second video buffer on your device and post a clip to chat.
- **Per-person audio mixer:** Adjust each person's volume (0% to 200%), mute them locally, turn on automatic speaker leveling, duck stream audio while people talk, or tune a 5-band EQ per friend.

Current limits:

- Calls work in DMs and group DMs only. Server voice channels are not built yet.
- Camera video calls are not implemented yet. Only screen sharing sends video.
- Direct peer-to-peer calls, 120 fps streams, resolution/FPS pickers, call history, and TURN relays are not shipped yet.

## Starting a call

Open a DM or group DM and choose **Start voice call**. The other person can **Answer** or **Decline**. Unanswered calls time out after 30 seconds.

## Chatting during a call

The conversation opens beside the call in wide windows and below it in narrower windows. Close chat to give the call more space. Choose **Chat** to bring it back. Drafts and pending attachments stay in place when you hide and reopen the same chat.

- Choose **Minimize call** or open another DM or server to keep talking while you browse. Choose **Back to call** to return. The red phone button leaves the call.
- When someone shares their screen, use the people button to hide or show participant tiles. A floating preview follows you when you minimize the call. Drag its bottom bar to move it or the corner to resize it. You can also focus either control and use the arrow keys.
- Click the three dots on a participant’s tile or right-click the tile to open their menu. Drag **Volume**, choose **Mute locally**, or open **Equalizer** to adjust individual frequency bands. The same menu lets you view their profile or send a DM.
- Incoming voice jitter and packet loss appear in the participant menu when available. The delay in the call header measures your connection to the media server.
- Open the arrows beside the microphone or headphones to change devices, noise suppression, voice activation, or listening volume. Click your own tile to open **Voice and audio**.

## Voice input and noise suppression

Open **Settings -> Voice and audio** to pick input/output devices, set mic gain (0% to 200%), and choose how your mic transmits:

- **Open mic:** Always transmits while unmuted.
- **Voice activity:** Opens the mic when you speak, using automatic or manual sensitivity.
- **Push-to-talk:** Transmits while holding a key (`F6` to `F10`, default `F8`), with a configurable release delay (0 to 1000 ms). On the desktop app, push-to-talk works globally even when another app is focused.

**Noise suppression** has four modes:

- **Best (DeepFilterNet, default):** Removes background noise while keeping your voice clear. Downloads an 11 MB WebAssembly model once when a call or mic test starts and adds about 40 ms of latency. Includes an adjustable **Suppression strength** slider.
- **Enhanced (RNNoise):** Lighter on CPU, but trims more voice detail.
- **Standard:** Uses the browser's built-in noise suppression.
- **Off:** No noise suppression.

If DeepFilterNet fails to load or your computer cannot keep up, the client falls back to RNNoise without dropping your mic. If RNNoise also fails, a noise gate takes over using your voice activation threshold. Settings shows which suppressor is active during a mic test. DeepFilterNet does not remove other people speaking in the same room.

To rebuild the DeepFilterNet WebAssembly bundle after editing `client/denoise`, run `node client/denoise/build.mjs` (requires the `wasm32-unknown-unknown` Rust target; outputs `client/src/call/deepFilter.wasm.gz`).

## Per-person mixer, leveling, and EQ

Everything in the call mixer is local to your device and never changes what other people hear:

- **Per-participant volume and mute:** Set each speaker from 0% to 200% or mute them locally.
- **Automatic speaker leveling:** Normalizes quiet and loud voices toward a -22 dB target (up to +/-12 dB adjustment).
- **Stream ducking:** Lowers shared-screen audio while someone is talking.
- **Per-friend 5-band EQ:** Boost or cut 100 Hz (Bass), 400 Hz (Low mid), 1.5 kHz (Mid), 4 kHz (Presence), and 10 kHz (Treble) by +/-12 dB. Settings persist per friend.

## Shared clips

While sharing your screen, click **Clips** in the call header or the minimized call card to start a local rolling recording. Clips always start off at the beginning of a share.

- Records only your own shared screen as WebM video (capped at 30 fps). No mic, call audio, or screen audio is recorded.
- **Settings -> Voice and audio -> Screen sharing and clips -> Clip length** chooses **15**, **30** (default), or **60** seconds. Once warmed up, the buffer holds between that length and roughly twice it, unless it hits its memory cap (~80 MB for 15s/30s, ~110 MB for 60s). Changes take effect the next time you enable Clips.
- Nothing leaves your machine until you click the scissors icon, preview the clip, and choose **Share to call chat** (or **Discard**).
- Stopping the share or leaving the call clears the buffer and any unsent clip.

## Pointing and zooming on a shared screen

- **Zoom (local to you):** Zoom from 1x to 8x using the mouse wheel, trackpad/touch pinch, or zoom buttons. Double-click to zoom in or reset.
- **Laser pointer (visible to everyone):** When the host leaves **Pointers on**, holding the left mouse button or one finger draws a live laser dot on the screen. While pointers are on, pan with middle-button drag or two-finger drag; adding a second finger stops the dot and starts pinch zoom.
- When the host turns pointers off, left-drag and one-finger drag pan again. Both zoom and pointers turn off automatically while you control the host through Share Play.

## Verify a call locally

Start the [media service](../architecture/calls.md#how-to-run) (`cargo run -p media`) alongside the API and client. Use two accounts with an existing DM in browsers that have mic and screen-capture permissions.

1. Open the same DM in both sessions.
2. Click **Start voice call** in session A and **Answer** in session B. Speak on both sides and confirm two-way audio.
3. Click **Share screen** and pick a window. Confirm session B sees the stream and that it closes when you stop sharing.
4. Turn on **Clips**, wait a few seconds, grab a clip, confirm the preview plays, and share it to call chat.
5. Toggle speaker leveling or a friend's EQ in the mixer and confirm the local audio changes.
6. Type a draft, attach a file, and hide and reopen chat. Confirm both are still there. Resize the window to 800×600 and check that the latest messages and composer are visible.
7. Open a different DM and a server, then choose **Back to call**. Confirm that the original conversation opens and audio continues.
8. Click **Leave call** and confirm both sides leave cleanly.

For automated voice-path checks, run [scripts/smoke-calls.sh](../../scripts/smoke-calls.sh). For technical architecture and signaling details, see [docs/architecture/calls.md](../architecture/calls.md).
