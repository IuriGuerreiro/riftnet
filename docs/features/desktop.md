# Electron desktop

[Launch the desktop client](../../README.md#desktop-app) against a local test stack. It shares the React client and Chromium calling pipeline with the web client. The Electron bridge supplies the app-owned screen/window picker, native notifications, global push-to-talk, and updates. Ordinary browser clients do not use that bridge.

## Check desktop behaviors

- **Screen selection:** start a DM call, choose to share, select a screen or window in the app picker, and confirm the receiver sees that source. Cancel and check that no share starts.
- **Push-to-talk:** enable it in voice settings, configure a shortcut, and check talking and release while another app has focus.
- **Notifications:** use a second account to send a message while the desktop window is unfocused. Check the popup opens the conversation. Log out and confirm outstanding popups close. See [Notifications](notifications.md) for preference tests.
- **Updates:** use a packaged build and the appropriate feed; a development renderer is not enough to verify installation. See [deployment](../architecture/deployment.md#5-release-the-desktop-app).

## Share Play

The host needs the Electron app on Windows or Linux X11, must share a whole monitor, and must approve the viewer request locally. Wayland hosts and browser hosts cannot give control. Verify only in a clean local test session: approve the request, use benign pointer input, revoke with Ctrl+Shift+F12, and confirm control ends. Also check that ending the share ends control. Zoom and laser-pointer gestures are unavailable to the viewer while controlling.
