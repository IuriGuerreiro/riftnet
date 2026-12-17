# Spike: native Windows capture and encode

Not part of the app. It shows that Riftnet can capture and encode a screen share without Chrome.

`Windows.Graphics.Capture` -> resize on the graphics card (NV12) -> the card's H.264 encoder through Media Foundation. Frames never leave the graphics card and nothing waits for a copy to finish. It sends nothing.

Measured on an RTX 3090 (Windows 11 25H2, 240 Hz) while another program also used the card:

| Case | Encoded FPS |
|---|---|
| 1080p, light scene | 120.0 for 12 s |
| 1440p, light scene | 102-111 |
| 1080p, graphics card 80-97% busy | 72-119 |
| 4K, 60 FPS target | 50 (60 in calm seconds) |

Median delay from capture to encoded frame: 1-13 ms. The encoder was never the limit. A higher GPU priority gave no proven gain.

Known gaps: an unchanged screen sends no frames, one dark row stays at the top of cropped windows, sending is not built yet (plan: `str0m`).

Build: `cargo xwin build --release --target x86_64-pc-windows-msvc`. Run on Windows with `natenc.exe` next to the script: `node natenc.mjs <electron.exe>`.

Never inject code into games to capture them: anti-cheat can ban players.
