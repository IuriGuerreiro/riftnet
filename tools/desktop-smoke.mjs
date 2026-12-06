import { execFileSync, spawn } from "node:child_process";
import path from "node:path";

const root = path.join(import.meta.dirname, "..");
const binary = process.argv[2] ?? path.join(root, "client", "release", "linux-unpacked", "riftnet");
const PORT = 9333;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const env = { ...process.env, XDG_SESSION_TYPE: "x11" };
delete env.WAYLAND_DISPLAY;
const app = spawn(
  binary,
  ["--disable-gpu", `--remote-debugging-port=${PORT}`, "--use-fake-device-for-media-stream"],
  { env, stdio: ["ignore", "ignore", "inherit"] },
);

let failed = 0;
function check(name, ok, info) {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  ${JSON.stringify(info)}`}`);
}

try {
  let page;
  for (let i = 0; i < 60 && !page; i++) {
    await sleep(500);
    try {
      const targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
      page = targets.find((t) => t.type === "page" && t.url.startsWith("app://"));
    } catch {
      page = undefined;
    }
  }
  if (!page) throw new Error("the app window never opened");

  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  let id = 0;
  const pending = new Map();
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    pending.get(d.id)?.(d);
    pending.delete(d.id);
  };
  const ev = (body) =>
    new Promise((resolve) => {
      const i = ++id;
      pending.set(i, (d) => {
        const r = d.result;
        resolve(
          r?.exceptionDetails
            ? { error: r.exceptionDetails.exception?.description }
            : r?.result?.value,
        );
      });
      ws.send(
        JSON.stringify({
          id: i,
          method: "Runtime.evaluate",
          params: {
            expression: `(async () => { ${body} })()`,
            awaitPromise: true,
            returnByValue: true,
          },
        }),
      );
    });

  for (let i = 0; i < 40; i++) {
    const ready = await ev(
      `return document.readyState === "complete" && location.origin === "app://riftnet"`,
    );
    if (ready === true) break;
    await sleep(250);
  }

  const basics = await ev(
    `return { origin: location.origin, bridge: typeof window.riftnet, node: typeof require }`,
  );
  check("served from app://riftnet", basics?.origin === "app://riftnet", basics);
  check(
    "bridge exposed, no Node in the page",
    basics?.bridge === "object" && basics.node === "undefined",
    basics,
  );

  const csp = await ev(
    `const s = document.createElement("script"); s.textContent = "window.__inline = 1"; document.head.append(s); return window.__inline === 1 ? "inline script ran" : "blocked"`,
  );
  check("CSP blocks inline scripts", csp === "blocked", csp);

  const supported = await ev(`return await window.riftnet.invoke("share_play_supported")`);
  check("IPC from the packaged app is trusted", typeof supported === "boolean", supported);

  const unknown = await ev(
    `try { await window.riftnet.invoke("nope"); return "accepted" } catch (e) { return e.message }`,
  );
  check(
    "unknown commands are rejected with a clean message",
    unknown === "Unknown command: nope",
    unknown,
  );

  const mic = await ev(
    `const s = await navigator.mediaDevices.getUserMedia({ audio: true }); const n = s.getAudioTracks().length; s.getTracks().forEach((t) => t.stop()); return n`,
  );
  check("microphone permission granted to the app", mic === 1, mic);

  await ev(
    `window.__ptt = []; window.riftnet.on("voice://push-to-talk", (p) => window.__ptt.push(p)); await window.riftnet.invoke("voice_shortcut", { key: "F8" }); return 1`,
  );
  await sleep(500);
  execFileSync("xdotool", ["keydown", "F8"]);
  await sleep(300);
  execFileSync("xdotool", ["keyup", "F8"]);
  await sleep(700);
  const ptt = await ev(
    `const r = window.__ptt; await window.riftnet.invoke("voice_shortcut", { key: null }); return r`,
  );
  check(
    "push-to-talk hotkey reports press and release",
    JSON.stringify(ptt) ===
      JSON.stringify([
        ["F8", true],
        ["F8", false],
      ]),
    ptt,
  );
  ws.close();
} catch (e) {
  failed++;
  console.log(`FAIL  ${e instanceof Error ? e.message : String(e)}`);
} finally {
  app.kill("SIGTERM");
}

if (failed) {
  console.log(`${failed} check(s) failed`);
  process.exit(1);
}
console.log("desktop smoke OK");
