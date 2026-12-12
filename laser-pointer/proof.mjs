// Two real Riftnet clients (headless Chromium) in one call. Host shares a
// canvas test pattern; pointer input is CDP Input.dispatchMouseEvent.
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const OUT = process.argv[2];
const [TA, TB] = [process.argv[3], process.argv[4]].map((f) => JSON.parse(readFileSync(f, "utf8")));
const UI = process.env.UI_URL;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = [];
const note = (s) => {
  console.log(s);
  log.push(s);
};

async function browser(name, port, w, h) {
  const proc = spawn("chromium", [
    "--headless=new",
    `--remote-debugging-port=${port}`,
    "--use-fake-ui-for-media-stream",
    "--use-fake-device-for-media-stream",
    "--autoplay-policy=no-user-gesture-required",
    "--screen-info={1600x1200}",
    "--disable-background-timer-throttling",
    "--disable-renderer-backgrounding",
    `--window-size=${w},${h}`,
    `--user-data-dir=${OUT}/profile-${name}`,
    "about:blank",
  ]);
  for (let i = 0; i < 40; i++) {
    try {
      await fetch(`http://127.0.0.1:${port}/json/version`);
      break;
    } catch {
      await sleep(250);
    }
  }
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = list.find((t) => t.type === "page");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let n = 0;
  const wait = {};
  const handlers = {};
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) wait[m.id]?.(m);
    else handlers[m.method]?.(m.params);
  };
  await new Promise((r) => (ws.onopen = r));
  const cmd = (method, params = {}) =>
    new Promise((r, j) => {
      const id = ++n;
      wait[id] = (m) => (m.error ? j(new Error(method + ": " + m.error.message)) : r(m.result));
      ws.send(JSON.stringify({ id, method, params }));
    });
  const ev = async (expr) => {
    const r = await cmd("Runtime.evaluate", {
      expression: expr,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
    });
    if (r.exceptionDetails) throw new Error(name + ": " + JSON.stringify(r.exceptionDetails));
    return r.result.value;
  };
  await cmd("Page.enable");
  await cmd("Emulation.setDeviceMetricsOverride", {
    width: w,
    height: h,
    deviceScaleFactor: 1,
    mobile: false,
  });
  const frames = [];
  let rec = false;
  handlers["Page.screencastFrame"] = (p) => {
    void cmd("Page.screencastFrameAck", { sessionId: p.sessionId });
    if (rec) frames.push({ t: p.metadata.timestamp, data: p.data });
  };
  const c = {
    name,
    proc,
    cmd,
    ev,
    frames,
    size: { w, h },
    async resize(nw, nh) {
      c.size = { w: nw, h: nh };
      await cmd("Emulation.setDeviceMetricsOverride", {
        width: nw,
        height: nh,
        deviceScaleFactor: 1,
        mobile: false,
      });
    },
    async startRec() {
      rec = true;
      await cmd("Page.startScreencast", { format: "jpeg", quality: 80, everyNthFrame: 1 });
    },
    async stopRec() {
      rec = false;
      await cmd("Page.stopScreencast");
    },
    async shot(file) {
      const r = await cmd("Page.captureScreenshot", { format: "png" });
      writeFileSync(`${OUT}/${file}`, Buffer.from(r.data, "base64"));
      note(`screenshot ${file}`);
    },
    async mouse(type, x, y) {
      await cmd("Input.dispatchMouseEvent", {
        type,
        x,
        y,
        button: type === "mouseMoved" ? (c.held ? "left" : "none") : "left",
        buttons: c.held || type === "mousePressed" ? 1 : 0,
        clickCount: type === "mouseMoved" ? 0 : 1,
        pointerType: "mouse",
      });
      if (type === "mousePressed") c.held = true;
      if (type === "mouseReleased") c.held = false;
    },
    async glide(from, to, ms = 700) {
      const steps = Math.max(2, Math.round(ms / 16));
      for (let i = 1; i <= steps; i++) {
        const k = i / steps;
        await c.mouse("mouseMoved", from.x + (to.x - from.x) * k, from.y + (to.y - from.y) * k);
        await sleep(ms / steps);
      }
    },
  };
  return c;
}

// Recognizable targets in the shared frame (normalized 0..1).
const TARGETS = {
  1: [0.15, 0.2],
  2: [0.5, 0.2],
  3: [0.85, 0.2],
  4: [0.15, 0.78],
  5: [0.5, 0.78],
  6: [0.85, 0.78],
};
const patternSrc = `(() => {
  const T = ${JSON.stringify(TARGETS)};
  const colors = ["#e11d48","#2563eb","#16a34a","#d97706","#9333ea","#0891b2"];
  const cv = document.createElement("canvas");
  cv.width = 1920; cv.height = 1080;
  const g = cv.getContext("2d");
  let f = 0;
  const draw = () => {
    g.fillStyle = "#f8fafc"; g.fillRect(0, 0, 1920, 1080);
    g.strokeStyle = "#cbd5e1"; g.lineWidth = 2;
    for (let x = 0; x <= 1920; x += 120) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 1080); g.stroke(); }
    for (let y = 0; y <= 1080; y += 120) { g.beginPath(); g.moveTo(0, y); g.lineTo(1920, y); g.stroke(); }
    Object.entries(T).forEach(([k, [x, y]], i) => {
      g.fillStyle = colors[i]; g.beginPath(); g.arc(x * 1920, y * 1080, 90, 0, 7); g.fill();
      g.fillStyle = "#fff"; g.beginPath(); g.arc(x * 1920, y * 1080, 14, 0, 7); g.fill();
      g.fillStyle = "#0f172a"; g.font = "bold 64px sans-serif"; g.textAlign = "center";
      g.fillText("TARGET " + k, x * 1920, y * 1080 + 160);
    });
    g.fillStyle = "#0f172a"; g.font = "bold 44px sans-serif"; g.textAlign = "center";
    g.fillText("SAFE TEST PATTERN · 1920×1080 · frame " + (f++), 960, 520);
    requestAnimationFrame(draw);
  };
  draw();
  const stream = cv.captureStream(30);
  navigator.mediaDevices.getDisplayMedia = async () => stream;
  return true;
})()`;

const login = (s) => `(() => {
  localStorage.setItem("auth", JSON.stringify({ state: {
    accessToken: ${JSON.stringify(s.access_token)},
    accessExpiresAt: ${JSON.stringify(s.access_expires_at)},
    refreshToken: ${JSON.stringify(s.refresh_token)},
    user: ${JSON.stringify(s.user)} }, version: 0 }));
  return true; })()`;

const stores = `(async () => {
  window.S = {
    calls: (await import("/src/stores/calls.ts")).useCalls,
    chat: (await import("/src/stores/chat.ts")).useChat,
    conn: (await import("/src/stores/connection.ts")).useConnection,
    ui: (await import("/src/stores/ui.ts")).useUi,
  };
  for (let i = 0; i < 100 && !S.conn.getState().ws; i++) await new Promise(r => setTimeout(r, 100));
  return !!S.conn.getState().ws; })()`;

// Where a normalized frame point is on screen, for the video matching sel.
const screenPoint = (sel, x, y) => `(() => {
  const v = document.querySelector(${JSON.stringify(sel)});
  const b = v.getBoundingClientRect();
  const s = Math.min(b.width / v.videoWidth, b.height / v.videoHeight);
  const w = v.videoWidth * s, h = v.videoHeight * s;
  return { x: b.left + (b.width - w) / 2 + ${x} * w, y: b.top + (b.height - h) / 2 + ${y} * h };
})()`;
// Dots shown, as normalized frame coordinates of their center.
const dotsOn = (sel) => `(() => {
  const v = document.querySelector(${JSON.stringify(sel)});
  if (!v) return [];
  const b = v.getBoundingClientRect();
  const s = Math.min(b.width / v.videoWidth, b.height / v.videoHeight);
  const w = v.videoWidth * s, h = v.videoHeight * s;
  return [...v.parentElement.querySelectorAll('[data-testid="laser-dot"]')].map((d) => {
    const r = d.getBoundingClientRect();
    return { x: +((r.left - b.left - (b.width - w) / 2) / w).toFixed(4),
             y: +((r.top - b.top - (b.height - h) / 2) / h).toFixed(4),
             opacity: +getComputedStyle(d).opacity, label: d.textContent };
  });
})()`;

const dc = `(async () => { const { peerConnection } = await import("/src/stores/calls.ts");
  let o = {}; (await peerConnection().getStats()).forEach(r => { if (r.type === "data-channel" && r.label === "laser") o = { sent: r.messagesSent, recv: r.messagesReceived, state: r.state }; });
  return JSON.stringify(o); })()`;
const HOST_VIDEO = 'video[aria-label="Your shared screen"]';
const VIEW_VIDEO = "main video";
let ok = true;
const check = (c, msg) => {
  note(`${c ? "PASS" : "FAIL"} ${msg}`);
  ok &&= c;
};
// Poll: the machine is shared and loaded, so allow up to 2.5 s for delivery.
const until = async (c, sel, pred) => {
  let last = [];
  for (let i = 0; i < 25; i++) {
    last = await c.ev(dotsOn(sel));
    if (pred(last)) return true;
    await sleep(100);
  }
  note(`  last seen: ${JSON.stringify(last)}`);
  return false;
};
const never = async (c, sel) => {
  for (let i = 0; i < 15; i++) {
    if ((await c.ev(dotsOn(sel))).length) return false;
    await sleep(100);
  }
  return true;
};
const near = (d, t, tol = 0.01) =>
  d && Math.abs(d.x - t[0]) <= tol && Math.abs(d.y - t[1]) <= tol;

mkdirSync(OUT, { recursive: true });
const A = await browser("host", 9441, 1280, 800);
const B = await browser("viewer", 9442, 1600, 900);
try {
  for (const [c, s] of [
    [A, TA],
    [B, TB],
  ]) {
    await c.cmd("Page.navigate", { url: `${UI}/` });
    await sleep(1500);
    await c.ev(login(s));
    await c.cmd("Page.navigate", { url: `${UI}/` });
  }
  await sleep(4000);
  check((await A.ev(stores)) && (await B.ev(stores)), "both clients logged in and connected");
  await A.ev(patternSrc);

  // Call setup goes through the app's stores (same path the buttons use).
  await A.ev(`(async () => { const ws = S.conn.getState().ws;
    await S.chat.getState().openDm(ws, ${JSON.stringify(TB.user.username)});
    const c = S.chat.getState().conversations[0];
    await S.chat.getState().select(ws, c.id);
    await S.calls.getState().call(ws, c.id); })()`);
  await sleep(1500);
  await B.ev(`(async () => {
    for (let i = 0; i < 100 && !S.calls.getState().incoming; i++) await new Promise(r => setTimeout(r, 100));
    await S.calls.getState().accept(S.conn.getState().ws); })()`);
  for (let i = 0; i < 50; i++) {
    if ((await A.ev(`S.calls.getState().joined`)) && (await B.ev(`S.calls.getState().joined`))) break;
    await sleep(200);
  }
  check(
    (await A.ev(`S.calls.getState().joined`)) && (await B.ev(`S.calls.getState().joined`)),
    "both joined the call",
  );
  for (const c of [A, B]) await c.ev(`S.ui.getState().setStageOpen(true)`);
  await sleep(500);
  // Real button click in the host's UI.
  await A.ev(`document.querySelector('button[aria-label="Share screen"]').click()`);
  for (let i = 0; i < 50; i++) {
    if (await B.ev(`(() => { const v = document.querySelector("main video"); return !!v && v.videoWidth > 0; })()`)) break;
    await sleep(200);
  }
  await sleep(1500);
  const vsize = await B.ev(
    `(() => { const v = document.querySelector("main video"); return v && [v.videoWidth, v.videoHeight]; })()`,
  );
  check(vsize?.[0] > 0, `viewer receives the share (${vsize})`);
  check(
    await A.ev(`S.calls.getState().current.laserUserIds.length === 1`),
    "host share allows pointers by default",
  );
  await A.shot("01-host-sharing-pointers-on.png");
  await B.shot("02-viewer-sees-share.png");

  await A.startRec();
  await B.startRec();
  await sleep(600);

  // Scene 1: viewer holds and points 2 -> 5 -> 3, then releases.
  note("scene 1: viewer (1600x900 tile) points at targets 2, 5, 3");
  const pv = async (k) => B.ev(screenPoint(VIEW_VIDEO, ...TARGETS[k]));
  await A.ev(`(async () => { const { useLaser } = await import("/src/call/laser.ts");
    window.arrivals = []; useLaser.subscribe((st) => { for (const d of st.dots.values()) if (d.releasedAt === null) window.arrivals.push([Math.round(performance.now()), +d.y.toFixed(3)]); }); })()`);
  let p = await pv(2);
  await B.mouse("mouseMoved", p.x - 200, p.y + 120);
  await B.mouse("mousePressed", p.x - 200, p.y + 120);
  await B.glide({ x: p.x - 200, y: p.y + 120 }, p, 600);
  await sleep(700);
  check(await until(A, HOST_VIDEO, (d) => near(d[0], TARGETS[2])), "host sees viewer's dot on target 2");
  check(await until(B, VIEW_VIDEO, (d) => near(d[0], TARGETS[2])), "viewer sees own dot on target 2");
  await A.shot("03-host-sees-viewer-dot-target2.png");
  await B.shot("04-viewer-points-target2.png");
  let q = await pv(5);
  await B.glide(p, q, 900);
  note(`viewer own dot right after glide ${JSON.stringify((await B.ev(dotsOn(VIEW_VIDEO)))[0])}`);
  await sleep(700);
  note(`viewer own dot +700ms ${JSON.stringify((await B.ev(dotsOn(VIEW_VIDEO)))[0])}`);
  const h5 = (await A.ev(dotsOn(HOST_VIDEO)))[0];
  note(`host dot at ${JSON.stringify(h5)} vs target 5 ${TARGETS[5]}`);
  await sleep(700);
  note(`host arrivals tail ${await A.ev(`(() => { const a = window.arrivals; const gaps = a.slice(1).map((x, i) => x[0] - a[i][0]); return JSON.stringify({ n: a.length, maxGap: Math.max(...gaps), tail: a.slice(-12) }); })()`)}`);
  note(`host dot +1400ms ${JSON.stringify((await A.ev(dotsOn(HOST_VIDEO)))[0])}`);
  check(await until(A, HOST_VIDEO, (d) => near(d[0], TARGETS[5])), "host sees viewer's dot on target 5");
  p = q;
  q = await pv(3);
  await B.glide(p, q, 900);
  await sleep(1400);
  check(await until(A, HOST_VIDEO, (d) => near(d[0], TARGETS[3])), "still on target 3 while held still");
  await B.mouse("mouseReleased", q.x, q.y);
  await sleep(150);
  await A.shot("05-host-release-fading.png");
  await sleep(700);
  check(await until(A, HOST_VIDEO, (d) => d.length === 0), "dot gone on host after release");
  check(await until(B, VIEW_VIDEO, (d) => d.length === 0), "dot gone on viewer after release");
  await A.shot("06-host-after-release.png");

  // Scene 2: host points on its preview; viewer sees it.
  note("scene 2: host (1280x800 preview) points at targets 4 -> 6");
  const ph = async (k) => A.ev(screenPoint(HOST_VIDEO, ...TARGETS[k]));
  p = await ph(4);
  await A.mouse("mouseMoved", p.x, p.y);
  await A.mouse("mousePressed", p.x, p.y);
  await sleep(600);
  check(await until(B, VIEW_VIDEO, (d) => near(d[0], TARGETS[4])), "viewer sees host's dot on target 4");
  q = await ph(6);
  await A.glide(p, q, 1000);
  await sleep(600);
  check(await until(B, VIEW_VIDEO, (d) => near(d[0], TARGETS[6])), "viewer sees host's dot on target 6");
  await B.shot("07-viewer-sees-host-dot-target6.png");
  await A.mouse("mouseReleased", q.x, q.y);
  await sleep(900);

  // Scene 3: viewer goes tall + fullscreen; host points again.
  note("scene 3: viewer resized to 900x1200 and fullscreen; host points 1 -> 5");
  await B.resize(900, 1200);
  await B.ev(`document.querySelector("main video").parentElement.requestFullscreen()`);
  await sleep(1200);
  check(await B.ev(`!!document.fullscreenElement`), "viewer share is fullscreen");
  p = await ph(1);
  await A.mouse("mouseMoved", p.x, p.y);
  await A.mouse("mousePressed", p.x, p.y);
  await sleep(600);
  const f1 = (await B.ev(dotsOn(VIEW_VIDEO)))[0];
  note(`viewer fullscreen dot ${JSON.stringify(f1)} vs target 1 ${TARGETS[1]}`);
  check(await until(B, VIEW_VIDEO, (d) => near(d[0], TARGETS[1])), "fullscreen tall viewer sees dot on target 1");
  q = await ph(5);
  await A.glide(p, q, 900);
  await sleep(600);
  check(await until(B, VIEW_VIDEO, (d) => near(d[0], TARGETS[5])), "fullscreen tall viewer sees dot on target 5");
  await B.shot("08-viewer-fullscreen-tall-target5.png");
  await A.mouse("mouseReleased", q.x, q.y);
  await sleep(900);
  check(await until(B, VIEW_VIDEO, (d) => d.length === 0), "fullscreen dot gone after release");
  await B.ev(`document.exitFullscreen()`);
  await B.resize(1600, 900);
  await sleep(1000);

  // Scene 4: host turns pointers off; viewer's hold draws nothing anywhere.
  note("scene 4: host clicks 'Pointers on' -> off; viewer tries to point");
  await A.ev(`[...document.querySelectorAll("button")].find(b => b.textContent.includes("Pointers on")).click()`);
  await sleep(1200);
  check(await B.ev(`S.calls.getState().current.laserUserIds.length === 0`), "viewer learns pointers are off");
  p = await pv(2);
  await B.mouse("mouseMoved", p.x, p.y);
  await B.mouse("mousePressed", p.x, p.y);
  await B.glide(p, await pv(5), 600);
  await sleep(500);
  check(await never(A, HOST_VIDEO), "host sees no dot at any point in 1.5 s while pointers are off");
  check(await never(B, VIEW_VIDEO), "viewer sees no dot at any point in 1.5 s while pointers are off");
  check(await B.ev(`!document.querySelector("main video").className.includes("cursor-crosshair")`), "viewer cursor is not a laser");
  await A.shot("09-host-pointers-off.png");
  await B.shot("10-viewer-pointers-off.png");
  await B.mouse("mouseReleased", p.x, p.y);
  await sleep(600);

  await A.stopRec();
  await B.stopRec();
  for (const c of [A, B]) {
    mkdirSync(`${OUT}/frames-${c.name}`, { recursive: true });
    const lines = [];
    c.frames.forEach((f, i) => {
      const file = `${OUT}/frames-${c.name}/${String(i).padStart(5, "0")}.jpg`;
      writeFileSync(file, Buffer.from(f.data, "base64"));
      const next = c.frames[i + 1]?.t ?? f.t + 0.5;
      lines.push(`file '${file}'`, `duration ${(next - f.t).toFixed(4)}`);
    });
    writeFileSync(`${OUT}/frames-${c.name}.txt`, lines.join("\n") + "\n");
    writeFileSync(`${OUT}/start-${c.name}.txt`, String(c.frames[0]?.t ?? 0));
    note(`${c.name}: ${c.frames.length} frames`);
  }
} catch (e) {
  note("FAIL " + e.stack);
  ok = false;
} finally {
  writeFileSync(`${OUT}/proof-log.txt`, log.join("\n") + "\n");
  A.proc.kill();
  B.proc.kill();
}
process.exit(ok ? 0 : 1);
