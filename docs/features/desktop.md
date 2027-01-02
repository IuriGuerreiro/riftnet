# Electron desktop

## How it works

The Riftnet desktop app runs the same React UI and Chromium WebRTC calling stack as the web app, wrapped in Electron with a small Rust native addon (`client/native`). Because it runs natively on your OS, it can do things a regular browser tab cannot:

- **App-owned screen and window picker:** Choose a monitor or window inside Riftnet's own UI instead of the browser's generic dialog.
- **Global push-to-talk:** Hold your push-to-talk key (`F6` to `F10`) while playing a game or using another app.
- **Share Play (remote control):** Let a viewer in your call control your keyboard and mouse on a shared monitor, with a local approval prompt and instant revoke hotkey.
- **Graphics card capture (Windows):** The app captures and encodes your screen on the graphics card, and you can pick which card to use. See [Stream quality](calls.md#stream-quality).
- **Graphics card encoding (Linux):** The app encodes your screen on the graphics card when a VA-API driver is installed, for example `mesa-va-drivers` for AMD on Ubuntu.
- **Windows Firewall fix:** If the firewall blocks a peer-to-peer call, the app can add a rule for Riftnet after Windows asks for permission.
- **Signed updates:** The app checks GitHub Releases on the Stable or Nightly channel and verifies each download with an Ed25519 signature. Updates install only when you choose to restart. Find them in **Settings → About**.
- **Native notifications:** Receive OS notification popups that clear automatically on sign-out.

Current platform support and limits:

- Packaged releases exist for **Windows x64** (NSIS installer) and **Linux x64** (AppImage). There is no macOS package yet. A Microsoft Store package can be built, but it is not a public download.
- There is no system tray icon yet.
- Linux Wayland supports screen capture via PipeWire. It needs `xdg-desktop-portal` and the package for your desktop. The app says so if the picker can't open.
- **Share Play remote input requires Windows or Linux X11.**
- Linux doesn't share screen audio yet.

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
