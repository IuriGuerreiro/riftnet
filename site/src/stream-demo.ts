import "./stream-demo.css";

function get<K extends keyof HTMLElementTagNameMap>(id: string, tag: K) {
  const node = document.getElementById(id);
  if (!node?.matches(tag)) throw new Error(`Missing demo control ${id}`);
  return node as HTMLElementTagNameMap[K];
}

const demo = get("stream-demo", "dialog");
const frame = get("frame", "div");
const media = get("media", "div");
const laser = get("laser", "span");
const beam = get("beam", "button");
const pan = get("pan", "button");
const zoom = get("zoom", "input");
const amount = get("amount", "output");
const minus = get("minus", "button");
const plus = get("plus", "button");
const hint = get("hint", "p");

interface Point {
  x: number;
  y: number;
}

const center = { x: 0.5, y: 0.5 };
const pointers = new Map<number, Point>();
let anchor = center;
let offset = { x: 0, y: 0 };
let scale = 1;
let panning = false;
let pinched = false;

function setView(next: number, at = anchor, target = at) {
  const size = Math.max(1, Math.min(8, next));
  const clamp = (n: number) => Math.min(0, Math.max(1 - size, n));
  offset = {
    x: clamp(target.x - (at.x - offset.x) * (size / scale)),
    y: clamp(target.y - (at.y - offset.y) * (size / scale)),
  };
  scale = size;
  media.style.transform = `translate(${offset.x * 100}%, ${offset.y * 100}%) scale(${scale})`;
  zoom.value = String(scale);
  fillTrack(zoom);
  amount.value = `${Number(scale.toFixed(2))}×`;
  zoom.setAttribute("aria-valuetext", amount.value);
  minus.disabled = scale === 1;
  plus.disabled = scale === 8;
}

function point(p: Point) {
  laser.hidden = p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1;
  if (laser.hidden) return;
  anchor = p;
  laser.classList.toggle("flip-x", p.x > 0.75);
  laser.classList.toggle("flip-y", p.y > 0.7);
  laser.style.left = `${p.x * 100}%`;
  laser.style.top = `${p.y * 100}%`;
}

function release() {
  laser.hidden = true;
  for (const id of pointers.keys()) {
    if (frame.hasPointerCapture(id)) frame.releasePointerCapture(id);
  }
  pointers.clear();
  pinched = false;
}

function tool(move: boolean) {
  release();
  panning = move;
  frame.classList.toggle("panning", move);
  beam.setAttribute("aria-pressed", String(!move));
  pan.setAttribute("aria-pressed", String(move));
  if (matchMedia("(pointer: coarse)").matches) {
    hint.textContent = move ? "Drag to pan. Pinch to zoom." : "Hold to point. Pinch to zoom.";
  } else {
    hint.textContent = move
      ? "Drag to pan. Double-click to reset."
      : "Hold to point. Scroll to zoom. Double-click for 2×.";
  }
}

function reset() {
  tool(false);
  anchor = center;
  setView(1);
}

function position(event: MouseEvent) {
  const rect = frame.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) / rect.width,
    y: (event.clientY - rect.top) / rect.height,
  };
}

function pair(a: Point, b: Point) {
  return {
    mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    distance: Math.hypot((a.x - b.x) * frame.clientWidth, (a.y - b.y) * frame.clientHeight),
  };
}

frame.addEventListener("pointerdown", (event) => {
  if (event.button !== 0 || pointers.size >= 2) return;
  frame.focus({ preventScroll: true });
  frame.setPointerCapture(event.pointerId);
  const p = position(event);
  pointers.set(event.pointerId, p);
  if (pointers.size === 2) {
    pinched = true;
    laser.hidden = true;
  } else if (!panning) point(p);
});

function endPointer(event: PointerEvent) {
  if (!pointers.delete(event.pointerId)) return;
  laser.hidden = true;
  if (pointers.size === 0) pinched = false;
}

frame.addEventListener("pointermove", (event) => {
  const previous = pointers.get(event.pointerId);
  if (!previous) return;
  if (!(event.buttons & 1)) {
    endPointer(event);
    return;
  }
  const p = position(event);
  pointers.set(event.pointerId, p);
  if (pointers.size === 2) {
    const [a, b] = pointers.values();
    const other = a === p ? b : a;
    const before = pair(previous, other);
    const after = pair(p, other);
    if (before.distance > 0)
      setView((scale * after.distance) / before.distance, before.mid, after.mid);
    anchor = after.mid;
  } else if (panning) {
    setView(scale, previous, p);
    anchor = center;
  } else if (!pinched) point(p);
});
frame.addEventListener("pointerup", endPointer);
frame.addEventListener("lostpointercapture", endPointer);
frame.addEventListener("pointercancel", endPointer);
frame.addEventListener("blur", release);
window.addEventListener("blur", release);
document.addEventListener("visibilitychange", release);

frame.addEventListener(
  "wheel",
  (event) => {
    event.preventDefault();
    const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1);
    anchor = position(event);
    setView(
      scale * Math.exp(-Math.max(-200, Math.min(200, pixels)) * (event.ctrlKey ? 0.01 : 0.002)),
    );
  },
  { passive: false },
);
frame.addEventListener("dblclick", (event) => {
  if (scale > 1) reset();
  else setView(2, position(event));
});
frame.addEventListener("keydown", (event) => {
  if (event.key === " " && !playback.hidden) {
    event.preventDefault();
    if (!event.repeat) play.click();
    return;
  }
  const dx = Number(event.key === "ArrowRight") - Number(event.key === "ArrowLeft");
  const dy = Number(event.key === "ArrowDown") - Number(event.key === "ArrowUp");
  if (!(dx || dy) || pointers.size) return;
  event.preventDefault();
  if (panning) {
    setView(scale, center, { x: 0.5 - dx * 0.08, y: 0.5 - dy * 0.08 });
  } else {
    const clamp = (v: number) => Math.max(0.01, Math.min(0.99, v));
    point({ x: clamp(anchor.x + dx * 0.02), y: clamp(anchor.y + dy * 0.02) });
  }
});
frame.addEventListener("keyup", (event) => {
  if (event.key.startsWith("Arrow") && !pointers.size) laser.hidden = true;
});
beam.addEventListener("click", () => tool(false));
pan.addEventListener("click", () => {
  tool(true);
  if (scale === 1) setView(2);
});
minus.addEventListener("click", () => setView(scale - 0.5));
plus.addEventListener("click", () => setView(scale + 0.5));
zoom.addEventListener("input", () => setView(zoom.valueAsNumber));
get("reset", "button").addEventListener("click", reset);

const clip = get("clip", "input");
const video = get("video", "video");
const image = get("still", "img");
const play = get("play", "button");
const seek = get("seek", "input");
const playback = get("playback", "div");
const error = get("clip-error", "p");

const sample = get("sample", "button");
const elapsed = get("elapsed", "span");
const duration = get("duration", "span");
const viewer = get("viewer", "div");
const expand = get("expand", "button");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
let localUrl: string | undefined;

function fillTrack(input: HTMLInputElement) {
  const progress =
    (input.valueAsNumber - Number(input.min)) / (Number(input.max) - Number(input.min));
  input.style.setProperty("--fill", `${100 * progress}%`);
}

function time(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}

function syncProgress() {
  seek.value = String(video.currentTime);
  elapsed.textContent = time(video.currentTime);
  seek.setAttribute("aria-valuetext", elapsed.textContent);
  fillTrack(seek);
}

function syncPlay() {
  play.setAttribute("aria-label", video.paused ? "Play video" : "Pause video");
}

function start() {
  void video.play().catch(syncPlay);
}

function clearVideo() {
  video.pause();
  syncPlay();
  video.removeAttribute("src");
  video.load();
  if (localUrl) URL.revokeObjectURL(localUrl);
  localUrl = undefined;
  clip.value = "";
  reset();
}

function loadVideo(file?: File) {
  clearVideo();
  error.hidden = true;
  sample.hidden = !file;
  image.hidden = true;
  video.hidden = playback.hidden = false;
  if (file) video.removeAttribute("poster");
  else video.poster = "/brand/mountain-drive.webp";
  seek.disabled = true;
  seek.max = "1";
  duration.textContent = "0:00";
  syncProgress();
  if (file) localUrl = URL.createObjectURL(file);
  video.src = localUrl ?? "/brand/mountain-drive.mp4";
  video.setAttribute(
    "aria-label",
    file ? "Local video preview" : "A car on a winding mountain road",
  );
  if (file || !reducedMotion.matches) start();
}

get("choose", "button").addEventListener("click", () => clip.click());
sample.addEventListener("click", () => loadVideo());
clip.addEventListener("change", () => {
  const file = clip.files?.[0];
  if (file) loadVideo(file);
});
video.addEventListener("error", () => {
  if (!video.error || !demo.open) return;
  if (localUrl) {
    loadVideo();
    error.textContent = "Couldn’t play that file. Try another video.";
  } else {
    image.hidden = false;
    video.hidden = playback.hidden = true;
    error.textContent =
      "The sample video is unavailable. Try the tools on this image or open your own video.";
  }
  error.hidden = false;
});
video.addEventListener("durationchange", () => {
  if (!Number.isFinite(video.duration) || !video.duration) return;
  seek.disabled = false;
  seek.max = String(video.duration);
  duration.textContent = time(Math.round(video.duration));
});
video.addEventListener("timeupdate", syncProgress);
seek.addEventListener("input", () => {
  video.currentTime = seek.valueAsNumber;
  syncProgress();
});
video.addEventListener("play", syncPlay);
video.addEventListener("pause", syncPlay);
play.addEventListener("click", () => {
  if (video.paused) start();
  else video.pause();
});

expand.hidden = !document.fullscreenEnabled;
expand.addEventListener("click", () => {
  const change =
    document.fullscreenElement === viewer ? document.exitFullscreen() : viewer.requestFullscreen();
  void change.catch(() => {
    error.textContent = "Fullscreen is unavailable in this browser.";
    error.hidden = false;
  });
});
document.addEventListener("fullscreenchange", () => {
  const fullscreen = document.fullscreenElement === viewer;
  expand.title = fullscreen ? "Exit fullscreen" : "Enter fullscreen";
  expand.setAttribute("aria-label", expand.title);
  release();
});

for (const trigger of document.querySelectorAll("[data-demo]")) {
  trigger.addEventListener("click", () => {
    demo.showModal();
    loadVideo();
  });
}
demo.addEventListener("close", () => {
  if (document.fullscreenElement === viewer) void document.exitFullscreen();
  clearVideo();
});
demo.addEventListener("click", (event) => {
  if (event.target !== demo) return;
  const box = demo.getBoundingClientRect();
  if (
    event.clientX < box.left ||
    event.clientX > box.right ||
    event.clientY < box.top ||
    event.clientY > box.bottom
  )
    demo.close();
});
