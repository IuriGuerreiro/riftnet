# Calls and screen sharing

In a direct message, choose **Call**. The recipient can accept or decline the incoming call. During a call, the controls include mute, **Share screen**, and **Hang up**.

## Check a two-person call

[Start the media service](../architecture/calls.md#how-to-run) and use two accounts with an existing DM. Use browsers with microphone access and screen capture support.

1. Use two browser sessions with microphone access. Open the same DM in both.
2. Choose **Call** in the first session and **Accept** in the second. Speak on each side and confirm the other side hears you.
3. Choose **Share screen** and pick a window in the browser prompt. Confirm the other session shows that window and stops showing it when you stop sharing.
4. Choose **Hang up**. Confirm both sessions leave the call and audio stops.

The [voice smoke](../../scripts/smoke-calls.sh) checks audio flow through the running stack. The journey above also checks the rendered controls and screen sharing.

## Watch together (YouTube)

During a call, choose **Watch together** (the clapperboard) and paste a YouTube link. Everyone in the call watches the same video, in sync, in the place where a shared screen would show.

- Anyone in the call can play, pause, seek, switch the video, or **Stop for everyone**. A short notice says who did it, like "Ana paused".
- Each person streams from YouTube themselves. Riftnet only syncs the state (`CallWatch` → `Call.watch`), and the server stores only the 11-character video id.
- The volume slider on the video only changes your own volume.
- You can't share your screen and watch together at the same time.
- Players more than 1.5 s off are moved back in sync. Ads and buffering are per person, so you catch up afterwards.
- The player keeps playing in a small window when you leave the call view. Hiding that window keeps the sound.
- The YouTube player runs inside `watch-embed.html` on the web app's origin (`platform.webUrl`), and the app controls it with `postMessage`. YouTube rejects embeds without an http(s) referrer (error 153), and the desktop app loads from `tauri://localhost`. The bridge ships with the web app, so its message format must stay compatible with older desktop builds.

To check it, join a call from two sessions, start a video, then pause, seek, and switch videos from each side.
