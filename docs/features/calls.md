# Calls and screen sharing

In a direct message, choose **Call**. The recipient can accept or decline the incoming call. During a call, the controls include mute, **Share screen**, and **Hang up**.

## Check a two-person call

[Start the media service](../architecture/calls.md#how-to-run) and use two accounts with an existing DM. Use browsers with microphone access and screen capture support.

1. Use two browser sessions with microphone access. Open the same DM in both.
2. Choose **Call** in the first session and **Accept** in the second. Speak on each side and confirm the other side hears you.
3. Choose **Share screen** and pick a window in the browser prompt. Confirm the other session shows that window and stops showing it when you stop sharing.
4. Choose **Hang up**. Confirm both sessions leave the call and audio stops.

The [voice smoke](../../scripts/smoke-calls.sh) checks audio flow through the running stack. The journey above also checks the rendered controls and screen sharing.

## Shared clips

While you share your screen, choose **Clips** on the call card to keep recent footage on this device. Clips are off at the start of every share.

- Only your own shared screen is recorded, as WebM. Video only: no microphone, call voices or screen audio.
- The buffer holds 30 to 60 seconds, capped at about 80 MB in memory. Nothing leaves the device until you share.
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
