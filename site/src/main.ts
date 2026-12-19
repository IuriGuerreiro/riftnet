import "@fontsource-variable/rubik";
import "@fontsource-variable/figtree";
import "./styles.css";

function required<T extends Element>(match: T | null) {
  if (!match) throw new Error("Missing required page element");
  return match;
}

const menu = required(document.querySelector<HTMLButtonElement>(".menu"));
const links = required(document.querySelector("#links"));
const menuIcon = required(document.querySelector(".menu use"));

function setMenu(open: boolean) {
  menu.setAttribute("aria-expanded", String(open));
  menuIcon.setAttribute("href", open ? "#close" : "#menu");
}

menu.addEventListener("click", () => setMenu(menu.getAttribute("aria-expanded") !== "true"));
document.addEventListener("click", (event) => {
  if (event.target instanceof Node && !menu.contains(event.target)) setMenu(false);
});
document.addEventListener("focusin", (event) => {
  if (event.target instanceof Node && event.target !== menu && !links.contains(event.target))
    setMenu(false);
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && menu.getAttribute("aria-expanded") === "true") {
    setMenu(false);
    menu.focus();
  }
});

const demo = required(document.querySelector<HTMLDialogElement>("dialog"));
const frame = required(document.querySelector<HTMLElement>(".frame"));
const zoom = required(document.querySelector<HTMLInputElement>("#zoom"));
const amount = required(document.querySelector<HTMLOutputElement>("dialog output"));
let x = 50;
let y = 50;

function point(left: number, top: number) {
  x = Math.max(0, Math.min(100, left));
  y = Math.max(0, Math.min(100, top));
  frame.style.setProperty("--x", `${x}%`);
  frame.style.setProperty("--y", `${y}%`);
}

function updateZoom() {
  frame.style.setProperty("--zoom", zoom.value);
  amount.value = zoom.value + "×";
  zoom.setAttribute("aria-valuetext", amount.value);
}

function reset() {
  point(50, 50);
  zoom.value = "1";
  updateZoom();
}

for (const trigger of document.querySelectorAll("[data-demo]")) {
  trigger.addEventListener("click", () => {
    reset();
    demo.showModal();
  });
}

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

function movePointer(event: PointerEvent) {
  const box = frame.getBoundingClientRect();
  point(
    ((event.clientX - box.left) / box.width) * 100,
    ((event.clientY - box.top) / box.height) * 100,
  );
}

frame.addEventListener("pointerdown", (event) => {
  frame.setPointerCapture(event.pointerId);
  movePointer(event);
});
frame.addEventListener("pointermove", (event) => {
  if (frame.hasPointerCapture(event.pointerId)) movePointer(event);
});
frame.addEventListener("keydown", (event) => {
  switch (event.key) {
    case "ArrowLeft":
      point(x - 2, y);
      break;
    case "ArrowRight":
      point(x + 2, y);
      break;
    case "ArrowUp":
      point(x, y - 2);
      break;
    case "ArrowDown":
      point(x, y + 2);
      break;
    default:
      return;
  }
  event.preventDefault();
});
zoom.addEventListener("input", updateZoom);
required(document.querySelector("#reset")).addEventListener("click", reset);
