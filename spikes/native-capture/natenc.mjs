// Runs natenc.exe (native capture + graphics card encode) against the 3D scene. Sends nothing; writes one short test video of the scene next to this file.
// usage: node natenc.mjs <electron.exe>
import { spawn, spawnSync } from "node:child_process"; import { createServer } from "node:http"; import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path";
const exe = process.argv[2], here = import.meta.dirname, PORT = 17510, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const GAMES = /^(r5apex|cs2|valorant|fortnite|rocketleague|overwatch|gta(5|v|_)|eldenring|dota2|rustclient|cod(\d*|hq)?\.exe|bf\d)/i;
const game = () => spawnSync("tasklist", ["/fo", "csv", "/nh"], { encoding: "utf8" }).stdout.split(/\r?\n/).map((l) => l.split('"')[1] ?? "").find((n) => GAMES.test(n));
if (game()) { console.log("GAME RUNNING, not starting: " + game()); process.exit(2); }
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const srv = createServer((q, s) => { s.setHeader("Content-Type", "text/html"); s.end(readFileSync(join(here, "scene2.html"))); }).listen(PORT, "127.0.0.1");
const dir = mkdtempSync(join(tmpdir(), "riftnet-natenc-")); writeFileSync(join(dir, "package.json"), '{"name":"scene","main":"main.js"}');
writeFileSync(join(dir, "main.js"), `const {app,BrowserWindow,screen}=require("electron");app.setPath("userData",${JSON.stringify(join(dir, "data"))});app.commandLine.appendSwitch("disable-renderer-backgrounding");app.commandLine.appendSwitch("disable-backgrounding-occluded-windows");app.whenReady().then(async()=>{const s=screen.getPrimaryDisplay().scaleFactor,[W,H]=process.env.SCENE.split("x");const w=new BrowserWindow({x:0,y:0,width:Math.round(W/s),height:Math.round(H/s),useContentSize:true,frame:false,webPreferences:{backgroundThrottling:false}});await w.loadURL("http://127.0.0.1:${PORT}/scene?r="+process.env.RES);setInterval(async()=>console.log("SCENE "+await w.webContents.executeJavaScript("window.fps")),1000)});`);
const W = "window=Riftnet 3D Scene", K = ["w=2560", "h=1440", "mbps=35"], U = ["w=3840", "h=2160", "mbps=60"];
const H = [1, "1920x1080", W], Q = [...H, "prio=4"]; const cases = [[.5, "1920x1080", W, "out=" + join(here, "natenc-sample2.h264"), "secs=12"], [.5, "2560x1440", ...K], H, Q, Q, H, H, Q];
let sc = null, shape = "", sf = []; const kill = (p) => spawnSync("taskkill", ["/pid", String(p.pid), "/t", "/f"]);
try { for (const [res, size, ...args] of cases) { if (game()) { console.log("GAME STARTED, stopping"); break; }
  if (shape !== res + size) { if (sc) { kill(sc); await sleep(1200); } shape = res + size; sc = spawn(exe, [dir], { env: { ...env, SCENE: size, RES: String(res) } }); sc.stdout.on("data", (d) => { for (const m of String(d).matchAll(/SCENE (\d+)/g)) sf.push(+m[1]); }); await sleep(6000); if (!sf.at(-1)) { console.log("SCENE MISSING, stopping"); break; } }
  sf = []; const r = await new Promise((ok) => { const p = spawn(join(here, "natenc.exe"), args); let b = ""; p.stdout.on("data", (d) => { b += d; }); p.stderr.on("data", (d) => { b += d; }); const t = setTimeout(() => p.kill(), 30000); p.on("exit", (c) => { clearTimeout(t); ok(b.trim() || "no output, exit " + c); }); });
  console.log(`scene load ${res}, ${size}, ${args.filter((x) => !x.startsWith("out=")).join(" ")}\n  ${r}\n  scene fps ${Math.round(sf.reduce((x, y) => x + y, 0) / (sf.length || 1))}`); await sleep(800); }
} finally { if (sc) kill(sc); srv.close(); await sleep(800); try { rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); } catch {} console.log("NATENC DONE"); process.exit(0); }
