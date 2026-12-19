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
  amount.value = `${Number(scale.toFixed(2))}×`;
  zoom.setAttribute("aria-valuetext", amount.value);
  minus.disabled = scale === 1;
  plus.disabled = scale === 8;
}

function point(p: Point) {
  laser.hidden = p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1;
  if (laser.hidden) return;
  anchor = p;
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
      ? "Drag or use the arrow keys to pan. Double-click to reset."
      : "Hold to point. Scroll to zoom. Double-click to toggle 2×.";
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

function useSample() {
  video.pause();
  if (video.hasAttribute("src")) {
    URL.revokeObjectURL(video.src);
    video.removeAttribute("src");
    video.load();
  }
  clip.value = "";
  image.hidden = false;
  video.hidden = playback.hidden = true;
  error.hidden = true;
  reset();
}

function start() {
  void video.play().catch(() => play.setAttribute("aria-label", "Play video"));
}

get("choose", "button").addEventListener("click", () => clip.click());
get("sample", "button").addEventListener("click", useSample);
clip.addEventListener("change", () => {
  const file = clip.files?.[0];
  if (!file) return;
  useSample();
  video.src = URL.createObjectURL(file);
  image.hidden = true;
  video.hidden = playback.hidden = false;
  start();
});
video.addEventListener("error", () => {
  if (!video.error) return;
  useSample();
  error.hidden = false;
});
video.addEventListener("loadedmetadata", () => {
  seek.max = String(video.duration);
});
video.addEventListener("timeupdate", () => {
  seek.value = String(video.currentTime);
});
seek.addEventListener("input", () => {
  video.currentTime = seek.valueAsNumber;
});
video.addEventListener("play", () => play.setAttribute("aria-label", "Pause video"));
video.addEventListener("pause", () => play.setAttribute("aria-label", "Play video"));
play.addEventListener("click", () => {
  if (video.paused) start();
  else video.pause();
});

for (const trigger of document.querySelectorAll("[data-demo]")) {
  trigger.addEventListener("click", () => {
    reset();
    demo.showModal();
  });
}
demo.addEventListener("close", useSample);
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
