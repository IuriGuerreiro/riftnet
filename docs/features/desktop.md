# Electron desktop

## How it works

The Riftnet desktop app runs the same React UI and Chromium WebRTC calling stack as the web app, wrapped in Electron with a small Rust native addon (`client/native`). Because it runs natively on your OS, it unlocks four things a regular browser tab cannot do:

- **App-owned screen and window picker:** Choose a monitor or window inside Riftnet's own UI instead of the browser's generic dialog.
- **Global push-to-talk:** Hold your push-to-talk key (`F6` to `F10`) while playing a game or using another app.
- **Share Play (remote control):** Let a viewer in your call control your keyboard and mouse on a shared monitor, with a local approval prompt and instant revoke hotkey.
- **Signed desktop updates and native notifications:** Check GitHub Releases on Stable or Nightly channels (verified with Ed25519 signatures) and receive OS notification popups that clear automatically on sign-out.

Current platform support and limits:

- Packaged releases exist for **Windows x64** (NSIS installer and Microsoft Store MSIX) and **Linux x64** (AppImage). There is no macOS package yet.
- There is no system tray icon yet.
- Linux Wayland supports screen capture via PipeWire, but **Share Play remote input requires Windows or Linux X11**.

## Share Play

Share Play lets a viewer drive the host's keyboard and mouse during a screen share (useful for coaching or troubleshooting).

Requirements and safety rules:

- The host must run the **Electron desktop app** on **Windows** or **Linux X11** (Wayland hosts and browser hosts cannot grant control).
- The host must share a **whole monitor**, not a single window.
- The host must approve each viewer request locally. Approval is refused if the emergency revoke hotkey (`Ctrl+Shift+F12`) fails to register.
- Either side can revoke control at any time. Pressing `Ctrl+Shift+F12`, stopping the screen share, losing connection for 2 seconds, or leaving the call immediately releases all held keys and stops control.
- Dangerous keys are filtered by a strict allowlist (Delete is always blocked; Backspace and F-keys are blocked on Linux and while remote Ctrl+Alt are held on Windows).
- Zoom and laser-pointer gestures turn off for the viewer while controlling.

## Verify desktop behaviors locally

Launch the desktop app against a local API and media stack with `pnpm desktop` (see [README.md](../../README.md#desktop-app)).

- **Screen selection:** Start a DM call, click **Share screen**, pick a monitor or window in Riftnet's picker, and confirm the other side sees it. Cancel once and confirm no share starts.
- **Push-to-talk:** Enable push-to-talk in **Settings -> Voice and audio**, focus another app, hold the shortcut, and confirm your mic transmits and releases cleanly.
- **Notifications:** Unfocus the desktop window and send a message from a second account. Confirm a native popup appears and clicking it focuses the chat. Sign out and confirm any open popups close. See [Notifications](notifications.md).
- **Share Play:** In a clean local test session on Windows or Linux X11, share a full monitor, request control from a viewer, approve locally, test benign pointer input, press `Ctrl+Shift+F12`, and confirm control ends. Also confirm stopping the share ends control.
- **Updates:** Test against a packaged build and release feed rather than `pnpm desktop`. See [deployment](../architecture/deployment.md#5-release-the-desktop-app).
