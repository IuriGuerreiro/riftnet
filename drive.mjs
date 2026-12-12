// Drives a real two-user call against the local verification stack and records evidence.
import { appendFileSync, mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const API = process.env.API_HTTP ?? "http://127.0.0.1:17100";
const UI = process.env.UI_URL ?? "http://127.0.0.1:17104";
const OUT = process.env.OUT;
const PATTERN = process.env.PATTERN;
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => {
  const line = a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ");
  console.log(line);
  appendFileSync(`${OUT}/run.log`, line + "\n");
};
let failed = 0;
const check = (ok, msg, extra) => {
  log(`${ok ? "PASS" : "FAIL"} ${msg}`, extra ?? "");
  if (!ok) failed++;
};

async function api(token, method, path, body) {
  const res = await fetch(API + path, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} ${res.status} ${text}`);
  return text ? JSON.parse(text) : {};
}

async function account(name) {
  const tag = `${name}_${Date.now().toString(36).slice(-5)}`;
  const s = await api(null, "POST", "/auth/register", {
    email: `${tag}@example.test`,
    password: "Zoom-Test-Pass-1!",
    device: { name: "zoom evidence", platform: "web" },
  });
  await api(s.access_token, "PUT", "/me/username", { username: tag });
  return { s: { ...s, user: { ...s.user, username: tag } }, username: tag };
}

const sharer = await account("sharer");
const viewer = await account("viewer");
await api(sharer.s.access_token, "POST", "/friends/requests", { username: viewer.username });
await api(viewer.s.access_token, "POST", `/friends/requests/${sharer.s.user.id}/accept`);
log("accounts", sharer.username, viewer.username);

const VIEW = { width: 1280, height: 800 };
async function launch(who, user, args = []) {
  const browser = await chromium.launch({
    executablePath: "/usr/bin/chromium",
    headless: true,
    env: { ...process.env, PULSE_SERVER: "unix:/nonexistent" },
    args: [
      ...(who === "viewer" ? ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] : []),
      "--autoplay-policy=no-user-gesture-required",
      ...args,
    ],
  });
  const ctx = await browser.newContext({
    viewport: VIEW,
    hasTouch: who === "viewer",
    recordVideo: { dir: `${OUT}/raw-${who}`, size: VIEW },
  });
  await ctx.grantPermissions(["microphone", "camera"], { origin: UI });
  const auth = JSON.stringify({
    state: {
      accessToken: user.s.access_token,
      accessExpiresAt: user.s.access_expires_at,
      refreshToken: user.s.refresh_token,
      user: user.s.user,
    },
    version: 0,
  });
  await ctx.addInitScript((a) => {
    if (location.origin.startsWith("http")) localStorage.setItem("auth", a);
  }, auth);
  if (who === "sharer")
    await ctx.addInitScript(() => {
      const md = navigator.mediaDevices;
      if (!md) return;
      const orig = md.getUserMedia.bind(md);
      md.getUserMedia = async (c) => {
        if (c && c.audio && !c.video) {
          const ac = new AudioContext();
          const dest = ac.createMediaStreamDestination();
          const osc = ac.createOscillator();
          const gain = ac.createGain();
          gain.gain.value = 0;
          osc.connect(gain).connect(dest);
          osc.start();
          window.__silentMic = true;
          return dest.stream;
        }
        return orig(c);
      };
      const gdm = md.getDisplayMedia.bind(md);
      md.getDisplayMedia = async (c) => {
        try {
          const s = await gdm(c);
          console.error("GDM ok", JSON.stringify(c), s.getVideoTracks()[0]?.label);
          return s;
        } catch (e) {
          console.error("GDM fail", JSON.stringify(c), String(e));
          throw e;
        }
      };
    });
  const page = await ctx.newPage();
  page.on("console", (m) => m.type() === "error" && log(`[${who} console]`, m.text()));
  await page.goto(UI + "/");
  return { browser, ctx, page };
}

let A, B;
process.on("uncaughtException", async (e) => {
  console.log("ERROR", e.message);
  for (const [n, x] of [["A", A], ["B", B]]) if (x) await x.page.screenshot({ path: `${OUT}/fail-${n}.png` }).catch(() => {});
  process.exit(2);
});
A = await launch("sharer", sharer, ["--auto-select-tab-capture-source-by-title=ZoomTestPattern", "--enable-features=AutoSelectTabCaptureSourceByTitle"]);
const pattern = await A.ctx.newPage();
await pattern.goto(PATTERN);
await A.page.bringToFront();
B = await launch("viewer", viewer);

const shot = async (p, name) => {
  await p.screenshot({ path: `${OUT}/${name}.png` });
  log("screenshot", name);
};
const store = (p, expr) =>
  p.evaluate(`(async () => {
    const { useCalls } = await import("/src/stores/calls.ts");
    const { useConnection } = await import("/src/stores/connection.ts");
    const { useChat } = await import("/src/stores/chat.ts");
    return (${expr})({ calls: useCalls, conn: useConnection, chat: useChat });
  })()`);

await A.page.waitForFunction(() => !!document.querySelector("nav, aside"), null, { timeout: 30000 });
await sleep(2500);
await store(A.page, `async (t) => { await t.chat.getState().openDm(t.conn.getState().ws, ${JSON.stringify(viewer.username)}); }`);
await sleep(1500);
await A.page.getByText(`@${viewer.username}`).first().click();
await A.page.getByRole("button", { name: "Start voice call" }).click();
await B.page.getByRole("button", { name: "Answer" }).click({ timeout: 20000 });
await sleep(4000);
check(
  (await store(A.page, `async (t) => t.calls.getState().joined`)) === true &&
    (await store(B.page, `async (t) => t.calls.getState().joined`)) === true,
  "both users joined the call",
);

await pattern.screenshot({ path: `${OUT}/00-shared-test-pattern-source.png` });
await A.page.bringToFront();
await A.page.locator('section[aria-label="Call"] button[aria-label="Share screen"]').click();
const tile = B.page.locator('section[aria-label="Call"] video').first();
await tile.waitFor({ timeout: 20000 });
await B.page.waitForFunction(
  () => {
    const v = document.querySelector('section[aria-label="Call"] video');
    return v && v.videoWidth > 0;
  },
  null,
  { timeout: 20000 },
);
await sleep(2000);

const videoInfo = (p) =>
  p.evaluate(() => {
    const v = document.querySelector('section[aria-label="Call"] video');
    if (!v) return null;
    const box = v.parentElement.getBoundingClientRect();
    return {
      transform: v.style.transform || "none",
      videoWidth: v.videoWidth,
      videoHeight: v.videoHeight,
      box: { w: Math.round(box.width), h: Math.round(box.height) },
      fullscreen: !!document.fullscreenElement,
      zoomLabel: document.querySelector('[aria-label="Stream zoom"] span')?.textContent ?? null,
    };
  });
const sharerInfo = () =>
  store(
    A.page,
    `async (t) => {
      const { peerConnection } = await import("/src/stores/calls.ts");
      const s = t.calls.getState();
      let out = null;
      (await peerConnection().getStats()).forEach((r) => {
        if (r.type === "outbound-rtp" && r.kind === "video" && (r.framesSent ?? 0) > 0)
          out = { frameWidth: r.frameWidth, frameHeight: r.frameHeight, framesSent: r.framesSent };
      });
      return {
        sharing: s.sharing,
        outbound: out,
        stageText: document.querySelector('section[aria-label="Call"]')?.innerText.includes("sharing your screen"),
        zoomUi: !!document.querySelector('[aria-label="Stream zoom"]'),
        anyTransform: [...document.querySelectorAll("video")].some((v) => v.style.transform),
      };
    }`,
  );
const sharerBaseline = await sharerInfo();
log("sharer baseline", sharerBaseline);
check(sharerBaseline.sharing === true, "sharer is sharing");

const vb = await tile.boundingBox();
const at = (fx, fy) => ({ x: vb.x + vb.width * fx, y: vb.y + vb.height * fy });
let info = await videoInfo(B.page);
log("viewer baseline", info);
check(info.videoWidth > 0 && info.transform === "none", "viewer receives the live share at 1x");
await shot(B.page, "01-viewer-baseline");
await shot(A.page, "01-sharer-baseline");

const hover = at(0.5, 0.5);
await B.page.mouse.move(hover.x, hover.y);
await sleep(600);
await shot(B.page, "02-viewer-zoom-controls-hover");

const wheelAt = async (fx, fy, dy, n) => {
  const p = at(fx, fy);
  await B.page.mouse.move(p.x, p.y);
  for (let i = 0; i < n; i++) {
    await B.page.mouse.wheel(0, dy);
    await sleep(120);
  }
};
await wheelAt(0.2, 0.25, -120, 6);
await sleep(500);
info = await videoInfo(B.page);
log("after wheel zoom", info);
check(info.transform !== "none" && info.zoomLabel !== "100%", "wheel zooms in at the cursor", info.zoomLabel);
await shot(B.page, "03-viewer-wheel-zoom");

const drag = async (from, to, steps = 25) => {
  await B.page.mouse.move(from.x, from.y);
  await B.page.mouse.down();
  for (let i = 1; i <= steps; i++) {
    await B.page.mouse.move(from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps);
    await sleep(30);
  }
  await B.page.mouse.up();
};
const beforePan = info.transform;
await drag(at(0.3, 0.4), at(0.7, 0.7));
await sleep(400);
info = await videoInfo(B.page);
log("after drag pan", info);
check(info.transform !== beforePan, "drag pans the zoomed view");
await shot(B.page, "04-viewer-pan");

await B.page.getByRole("button", { name: "Zoom in" }).click();
await sleep(400);
info = await videoInfo(B.page);
log("after zoom-in button", info);
await shot(B.page, "05-viewer-zoom-button");

await B.page.getByRole("button", { name: "Reset zoom" }).click();
await sleep(500);
info = await videoInfo(B.page);
check(info.transform === "none" && info.zoomLabel === "100%", "reset button returns to 1x");
await shot(B.page, "06-viewer-reset");

const dbl = at(0.75, 0.3);
await B.page.mouse.dblclick(dbl.x, dbl.y);
await sleep(500);
info = await videoInfo(B.page);
check(info.zoomLabel === "200%", "double-click zooms to 2x at the cursor", info.zoomLabel);
await shot(B.page, "07-viewer-dblclick-2x");
await B.page.mouse.dblclick(dbl.x, dbl.y);
await sleep(500);
info = await videoInfo(B.page);
check(info.transform === "none", "second double-click resets");

const sharerMid = await sharerInfo();
log("sharer during viewer zoom", sharerMid);
check(
  !sharerMid.anyTransform && !sharerMid.zoomUi && sharerMid.stageText &&
    sharerMid.outbound?.framesSent > sharerBaseline.outbound?.framesSent,
  "sharer unaffected: no transform, no zoom UI, still sending frames",
);
await shot(A.page, "08-sharer-during-viewer-zoom");

await B.page.mouse.move(hover.x, hover.y);
await B.page.getByRole("button", { name: "Fullscreen" }).click();
await sleep(1200);
info = await videoInfo(B.page);
check(info.fullscreen, "fullscreen entered", info.box);
await shot(B.page, "09-viewer-fullscreen");
const fb = await tile.boundingBox();
const fat = (fx, fy) => ({ x: fb.x + fb.width * fx, y: fb.y + fb.height * fy });
await B.page.mouse.move(fat(0.6, 0.6).x, fat(0.6, 0.6).y);
for (let i = 0; i < 8; i++) {
  await B.page.mouse.wheel(0, -120);
  await sleep(120);
}
await sleep(400);
const fsZoom = await videoInfo(B.page);
log("fullscreen zoom", fsZoom);
check(fsZoom.fullscreen && fsZoom.transform !== "none", "zoom works in fullscreen", fsZoom.zoomLabel);
await shot(B.page, "10-viewer-fullscreen-zoom");
{
  const from = fat(0.6, 0.6),
    to = fat(0.35, 0.3);
  await B.page.mouse.move(from.x, from.y);
  await B.page.mouse.down();
  for (let i = 1; i <= 25; i++) {
    await B.page.mouse.move(from.x + ((to.x - from.x) * i) / 25, from.y + ((to.y - from.y) * i) / 25);
    await sleep(30);
  }
  await B.page.mouse.up();
}
await sleep(400);
info = await videoInfo(B.page);
check(info.transform !== fsZoom.transform, "pan works in fullscreen");
await shot(B.page, "11-viewer-fullscreen-pan");
await B.page.mouse.move(fat(0.5, 0.5).x, fat(0.5, 0.5).y);
await B.page.getByRole("button", { name: "Fullscreen" }).click();
await sleep(1200);
info = await videoInfo(B.page);
check(!info.fullscreen && info.transform !== "none", "leaving fullscreen keeps the zoomed view", info);
await shot(B.page, "12-viewer-after-fullscreen");
await B.page.mouse.move(hover.x, hover.y);
await B.page.getByRole("button", { name: "Reset zoom" }).click();
await sleep(400);

const cdp = await B.ctx.newCDPSession(B.page);
const tvb = await tile.boundingBox();
const c = { x: tvb.x + tvb.width / 2, y: tvb.y + tvb.height / 2 };
const touch = (type, d) =>
  cdp.send("Input.dispatchTouchEvent", {
    type,
    touchPoints:
      type === "touchEnd"
        ? []
        : [
            { x: c.x - d, y: c.y, id: 1 },
            { x: c.x + d, y: c.y, id: 2 },
          ],
  });
await touch("touchStart", 40);
for (let d = 40; d <= 200; d += 8) {
  await touch("touchMove", d);
  await sleep(25);
}
await touch("touchEnd", 0);
await sleep(500);
info = await videoInfo(B.page);
check(info.transform !== "none", "two-finger pinch zooms (CDP touch events)", info.zoomLabel);
await shot(B.page, "13-viewer-pinch");
await B.page.mouse.move(hover.x, hover.y);
await B.page.getByRole("button", { name: "Reset zoom" }).click();
await sleep(400);

await wheelAt(0.5, 0.5, -120, 5);
const preControl = await videoInfo(B.page);
await store(
  B.page,
  `async (t) => {
    const s = t.calls.getState();
    t.calls.setState({ current: { ...s.current, control: { hostId: ${sharer.s.user.id}n, controllerId: ${viewer.s.user.id}n, granted: true, grantId: 0n, requestId: 0n } } });
  }`,
);
await sleep(800);
info = await videoInfo(B.page);
check(
  preControl.transform !== "none" && info.transform === "none" && info.zoomLabel === null,
  "granted control resets zoom and hides zoom controls (control state injected locally)",
  info,
);
await shot(B.page, "14-viewer-control-zoom-disabled");
const p = at(0.5, 0.5);
await B.page.mouse.move(p.x, p.y);
await B.page.mouse.wheel(0, -360);
await sleep(400);
info = await videoInfo(B.page);
check(info.transform === "none", "wheel does not zoom while controlling");
await store(
  B.page,
  `async (t) => { const s = t.calls.getState(); t.calls.setState({ current: { ...s.current, control: undefined } }); }`,
);
await sleep(600);

const sharerEnd = await sharerInfo();
log("sharer end", sharerEnd);
check(sharerEnd.sharing && !sharerEnd.anyTransform, "sharer still sharing, untouched, at the end");
await shot(A.page, "15-sharer-end");

await sleep(1000);
await A.page
  .locator('section[aria-label="Call"] button[aria-label="Stop sharing"]')
  .click({ timeout: 5000 })
  .catch((e) => log("teardown: sharer stop failed", e.message.split("\n")[0]));
await sleep(1500);
const vA = A.page.video(),
  vB = B.page.video();
await B.ctx.close();
await A.ctx.close().catch((e) => log("sharer close", e.message));
log("videos", await vB.path(), await vA.path().catch(() => "sharer video lost"));
await B.browser.close();
await A.browser.close().catch(() => {});
log(failed ? `FAILED ${failed}` : "ALL PASS");
process.exit(failed ? 1 : 0);
