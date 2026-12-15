# Calls and screen sharing

In a direct message, choose **Call**. The recipient can accept or decline the incoming call. During a call, the controls include mute, **Share screen**, and **Hang up**.

## Check a two-person call

[Start the media service](../architecture/calls.md#how-to-run) and use two accounts with an existing DM. Use browsers with microphone access and screen capture support.

1. Use two browser sessions with microphone access. Open the same DM in both.
2. Choose **Call** in the first session and **Accept** in the second. Speak on each side and confirm the other side hears you.
3. Choose **Share screen** and pick a window in the browser prompt. Confirm the other session shows that window and stops showing it when you stop sharing.
4. Choose **Hang up**. Confirm both sessions leave the call and audio stops.

The [voice smoke](../../scripts/smoke-calls.sh) checks audio flow through the running stack. The journey above also checks the rendered controls and screen sharing.

## Peer-to-peer request

In a direct call, choose **Go peer-to-peer** in the call header. The warning says the other person may see your IP address. They get the same warning and can choose **Use peer-to-peer** or **Stay on server**.

**Always allow peer-to-peer with …** skips the warning for that friend on this device. The other person still has to agree unless they allow it too. Turn it off in the **Call mixer**.

Once both agree, voice, screen and screen audio go straight between the two people. The header shows the state:

- **Connecting directly…**: the server still carries the call.
- **Peer-to-peer**: the direct link is in use. Choose it to go back to the server.
- **Couldn't connect directly**: some networks block direct links. The call stays on the server.

If the direct link drops, the call moves back to the server in about 3 seconds and returns to the direct link when it can. Quality is the same as on the server for now.

## Connection details and network test

The pulse button in the call header opens **Connection**. It updates every second and stays open while you stream:

- **Route**: server or peer-to-peer, with delay and lost packets.
- While someone streams: resolution, FPS, bitrate, and whether the **graphics card** or the **processor** does the video work. The person sharing also sees the captured FPS and what holds the stream back.

**Test network** works in peer-to-peer calls while nobody is streaming. It takes about 10 seconds, uses up to 40 MB, and both people see the result for each direction:

| Result | Speed | Lost | Delay |
| --- | --- | --- | --- |
| **Good** | 12 Mbps or more | 1% or less | 100 ms or less |
| **Risky** | in between | | |
| **Too weak** | under 5 Mbps | over 5% | over 250 ms |

Speed stops counting at 50 Mbps. On links that lose packets, the real speed can be higher than shown.

## Noise suppression

**Settings → Voice and audio → Noise suppression** has four choices:

- **Best · DeepFilterNet** (default): removes background noise and keeps the voice clear. The model downloads once when a call or mic test starts (about 11 MB) and adds about 40 ms of delay.
- **Enhanced · RNNoise**: lighter, but cuts more of the voice.
- **Standard**: the browser's built-in suppression.
- **Off**.

**Suppression strength** (Best only) limits how much noise is removed. Lower it if your voice sounds thin.

If DeepFilterNet can't load, or the computer is too slow for it, the call switches to RNNoise without dropping your mic. If RNNoise fails too, a noise gate opens the mic only when you speak, using the voice activation sensitivity. Settings shows which one is running during a mic test.

DeepFilterNet doesn't remove other people talking near you.

To rebuild the model after changing `client/denoise`, run `node client/denoise/build.mjs`. It needs the `wasm32-unknown-unknown` Rust target and writes `client/src/call/deepFilter.wasm.gz`.

## Shared clips

While you share your screen, choose **Clips** on the call card to keep recent footage on this device. Clips are off at the start of every share.

- Only your own shared screen is recorded, as WebM. Video only: no microphone, call voices or screen audio.
- **Settings → Voice and audio → Screen sharing → Clip length** picks 15, 30 (default) or 60 seconds. A clip holds at least that much and up to twice as much. The change applies the next time you turn on Clips.
- Memory use is about 80 MB at 15 or 30 seconds and about 110 MB at 60. Nothing leaves the device until you share.
- Choose the scissors to grab the recent moment. Preview it, then choose **Share to call chat** or **Discard**.
- Stopping the share or leaving the call deletes the buffer and any unsent clip.

To check it, share a window, turn on **Clips**, wait a few seconds, then clip. Confirm the preview plays, and that sharing posts a playable video in the call's conversation for the other person.

## Pointing and zooming on a shared screen

Viewers can zoom into a shared screen with the wheel, a trackpad or touch pinch, or the zoom buttons. Double-click zooms in or resets. Zoom is local to each viewer.

When the host leaves **Pointers on**, a viewer holds the left button or one finger on the screen to show a laser dot to everyone. Then:

- left-drag and one finger draw the dot, so they don't pan;
- pan with a middle-button drag or a two-finger drag;
- a second finger ends the dot and starts a pinch zoom.

When the host turns pointers off, left-drag and one finger pan again. Zoom and pointers both turn off while you control the host through Share Play.
