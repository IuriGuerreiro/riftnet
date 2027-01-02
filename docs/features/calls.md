# Calls and screen sharing

## How it works

You can start a voice call in any 1-on-1 DM or group DM (up to 5 people). By default, calls route through our media server (an SFU). That keeps IP addresses private and works without extra router setup, while letting everyone talk and watch a shared screen in the browser or desktop app.

What is supported today:

- **Voice calls:** Clear 48 kHz Opus voice with built-in noise suppression, open mic, voice activation, or push-to-talk.
- **Screen sharing:** Share a window or monitor at up to 1440p (up to 28 Mbps), with optional stereo screen audio.
- **Coaching tools:** Viewers can zoom into a shared screen (1x to 8x) and draw a live laser dot unless the host turns pointers off. Hosts on Windows or Linux X11 desktop builds can also grant temporary remote control through [Share Play](desktop.md#share-play).
- **Local clips:** While sharing your screen, you can keep a rolling 15, 30, or 60 second video buffer on your device and post a clip to chat.
- **Bots (early test):** Add your own bot to a call with the **Bots in this call** button. See [Add a bot to a call](bots.md#add-a-bot-to-a-call).
- **Per-person audio mixer:** Adjust each person's volume (0% to 200%), mute them locally, turn on automatic speaker leveling, duck stream audio while people talk, or tune a 5-band EQ per friend.

In a 1:1 call, you can also both agree to go [peer-to-peer](#peer-to-peer-request).

Current limits:

- Calls work in DMs and group DMs only. Server voice channels are not built yet.
- Camera video calls are not implemented yet. Only screen sharing sends video.
- Call history and TURN relays are not shipped yet.

## Stream quality

In a call, open the arrow next to the share button, or right-click the button or your own stream. You can change the resolution and frame rate while you share. Riftnet's own screen picker in the desktop app has the same button, so you can also choose before you start. The same choice is in **Settings → Voice and audio → Screen sharing**, and it applies to server and peer-to-peer calls.

| Resolution | 60 FPS | 120 FPS |
| --- | --- | --- |
| 1920 × 1080 | 8 Mbps (default) | 16 Mbps |
| 2560 × 1440 | 14 Mbps | 28 Mbps |

1080p at 60 FPS is the default. In **Screen sharing** you can also pick the graphics card: the Windows app lists your cards and uses the fastest unless you change it (restart needed).

These are upper limits. The 120 FPS setting is experimental. It depends on the graphics card: an Intel Iris Xe laptop kept 1080p at 120 FPS through the server, but not 1440p. The stream starts small and adapts to the connection. Open **Connection** to check the actual frame rate, resolution and GPU use on each device.

The video pauses while nobody has it on screen, and comes back when someone looks again. The sound keeps playing. The preview of your own screen runs at 15 FPS to save graphics card work. Viewers still get the full frame rate.

The Windows desktop app requires Windows Graphics Capture and hardware H.264 encoding to send. It requires a hardware H.264 decoder to receive. Video stops if the app detects a switch to software processing. Voice stays connected. Rejoin to restore video after a decoder failure.

Other clients can still use software encoding at 1080p60. Higher settings require hardware H.264 encoding and a compatible call.

## Peer-to-peer request

In a direct call, choose **Go peer-to-peer** in the call header. The warning says the other person may see your IP address. They get the same warning and can choose **Use peer-to-peer** or **Stay on server**.

**Always allow peer-to-peer with …** skips the warning for that friend on this device. The other person still has to agree unless they allow it too. Turn it off in the **Call mixer**.

Once both agree, voice, screen and screen audio go straight between the two people. The header shows the state:

- **Connecting directly…**: the server still carries the call.
- **Peer-to-peer**: the direct link is in use. Choose it to go back to the server.
- **Couldn't connect directly**: some networks block direct links. The call stays on the server. On Windows, if the firewall is the cause, the desktop app offers **Fix it**. Windows asks for permission first.

If the direct link drops, the call moves back to the server in about 3 seconds and returns to the direct link when it can. Quality is the same as on the server for now.

## Connection details and network test

The pulse button in the call header opens **Connection**. It updates every second and stays open while you stream:

- **Route**: server or peer-to-peer, with delay and lost packets.
- While someone streams: resolution, FPS, bitrate, and whether the **graphics card** or the **processor** does the video work. The person sharing also sees the captured FPS and what holds the stream back.

**Test network** works in peer-to-peer calls while nobody is streaming. It takes about 10 seconds, uses up to 40 MB, and both people see the result for each direction:

| Result | Speed | Lost | Delay |
| --- | --- | --- | --- |
| **Good** | 12 Mbps or more | 1% or less | 100 ms or less |
| **Risky** | in between | in between | in between |
| **Too weak** | under 5 Mbps | over 5% | over 250 ms |

Speed stops counting at 50 Mbps. On links that lose packets, the real speed can be higher than shown.

## Starting a call

Open a DM or group DM and choose **Start voice call**. The other person can **Answer** or **Decline**. Unanswered calls time out after 30 seconds. Answering or starting another call leaves the one you are in. If your microphone can't open, nothing rings and your current call keeps going. An answered call ends after 30 seconds if fewer than two people connect.

## Chatting during a call

The conversation opens beside the call in wide windows and below it in narrower windows. Close chat to give the call more space. Choose **Chat** to bring it back. Drafts and pending attachments stay in place when you hide and reopen the same chat.

- Choose **Minimize call** or open another DM or server to keep talking while you browse. Choose **Back to call** to return. The red phone button leaves the call.
- When someone shares their screen, use the people button to hide or show participant tiles. A floating preview follows you when you minimize the call. Drag its bottom bar to move it or the corner to resize it. You can also focus either control and use the arrow keys.
- Click the three dots on a participant’s tile or right-click the tile to open their menu. Drag **Volume**, choose **Mute locally**, or open **Equalizer** to adjust individual frequency bands. The same menu lets you view their profile or send a DM.
- Incoming voice jitter and packet loss appear in the participant menu when available. The delay in the call header measures your connection to the media server, or to the other person when the call is peer-to-peer.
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
- **Automatic volume balancing:** Normalizes quiet and loud voices toward a -22 dB target (up to +/-12 dB adjustment).
- **Lower stream audio while someone speaks:** Turns shared-screen audio down while someone is talking.
- **Per-friend 5-band EQ:** Boost or cut 100 Hz (Bass), 400 Hz (Low mid), 1.5 kHz (Mid), 4 kHz (Presence), and 10 kHz (Treble) by +/-12 dB. Settings persist per friend.

## Shared clips

While sharing your screen, click **Clips** in the call header or the minimized call card to start a local rolling recording. Clips always start off at the beginning of a share.

- Records only your own shared screen as WebM video (capped at 30 fps). No mic, call audio, or screen audio is recorded.
- **Settings -> Voice and audio -> Screen sharing and clips -> Clip length** chooses **15**, **30** (default), or **60** seconds. Once warmed up, the buffer holds between that length and roughly twice it, unless it hits its memory cap (~80 MB for 15s/30s, ~110 MB for 60s). Changes take effect the next time you enable Clips.
- Nothing leaves your machine until you click the scissors icon, preview the clip, and choose **Share to call chat** (or **Discard**).
- Stopping the share or leaving the call clears the buffer and any unsent clip.

## Watch together (YouTube, Twitch, and Kick)

During a call, choose **Watch together** (the clapperboard) and paste a YouTube, Twitch, or Kick link. Everyone in the call watches the same video, in sync, in the place where a shared screen would show.

- Anyone in the call can play, pause, seek, switch the video, or **Stop for everyone**. A short notice says who did it, like "Ana paused".
- Each person streams directly from the provider. Riftnet syncs playback state (`CallWatch` → `Call.watch`) and stores the video ID. Twitch and Kick IDs get a prefix such as `twitch:`.
- Twitch channels sync play and pause. Twitch VODs also support seeking. Live streams cannot seek.
- Kick channels use Kick’s official iframe embed. Kick does not document a playback-control API, so playback and volume stay in the Kick player and only affect you.
- For YouTube and Twitch, the volume slider on the video only changes your own volume.
- You can't share your screen and watch together at the same time.
- Players more than 1.5 s off are moved back in sync. Ads and buffering are per person, so you catch up afterwards.
- The player keeps playing in a small window when you leave the call view. Hiding that window keeps the sound.
- The YouTube and Twitch players run inside `watch-embed.html` on the web app's origin (`platform.webUrl`), and the app controls it with `postMessage`. YouTube rejects embeds without an http(s) referrer (error 153), and the desktop app loads from `app://riftnet`. The bridge ships with the web app, so its message format must stay compatible with older desktop builds.

To check it, join a call from two sessions, start a video, then pause, seek, and switch videos from each side.

## Pointing and zooming on a shared screen

- **Zoom (local to you):** Zoom from 1x to 8x using the mouse wheel, trackpad/touch pinch, or zoom buttons. Double-click to zoom in or reset.
- **Laser pointer (visible to everyone):** When the host leaves **Pointers on**, holding the left mouse button or one finger draws a live laser dot with a short fading trail on the screen, in your profile accent color if you set one. While pointers are on, pan with middle-button drag or two-finger drag; adding a second finger stops the dot and starts pinch zoom.
- When the host turns pointers off, left-drag and one-finger drag pan again. Both zoom and pointers turn off automatically while you control the host through Share Play.

## Verify a call locally

Start the [media service](../architecture/calls.md#how-to-run) (`cargo run -p media`) alongside the API and client. Use two accounts with an existing DM in browsers that have mic and screen-capture permissions.

1. Open the same DM in both sessions.
2. Click **Start voice call** in session A and **Answer** in session B. Speak on both sides and confirm two-way audio.
3. Click **Share screen** and pick a window. Confirm session B sees the stream and that it closes when you stop sharing.
4. Turn on **Clips**, wait a few seconds, grab a clip, confirm the preview plays, and share it to call chat.
5. Toggle automatic volume balancing or a friend's EQ in the mixer and confirm the local audio changes.
6. Type a draft, attach a file, and hide and reopen chat. Confirm both are still there. Resize the window to 800×600 and check that the latest messages and composer are visible.
7. Open a different DM and a server, then choose **Back to call**. Confirm that the original conversation opens and audio continues.
8. Click **Leave call** and confirm both sides leave cleanly.

For automated voice-path checks, run [scripts/smoke-calls.sh](../../scripts/smoke-calls.sh). For technical architecture and signaling details, see [docs/architecture/calls.md](../architecture/calls.md).
