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

menu.addEventListener("click", () => {
  const open = menu.getAttribute("aria-expanded") !== "true";
  setMenu(open);
  if (open) links.querySelector<HTMLElement>("a")?.focus();
});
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

const stage = required(document.querySelector<HTMLElement>(".stage"));
const tilt = matchMedia(
  "(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)",
);

function resetTilt() {
  stage.style.removeProperty("--tilt-x");
  stage.style.removeProperty("--tilt-y");
}

stage.addEventListener("pointermove", (event) => {
  if (!tilt.matches || event.pointerType !== "mouse") return;
  const { left, top, width, height } = stage.getBoundingClientRect();
  const axis = (position: number) => String(Math.max(-1, Math.min(1, position * 2 - 1)));
  stage.style.setProperty("--tilt-x", axis((event.clientX - left) / width));
  stage.style.setProperty("--tilt-y", axis((event.clientY - top) / height));
});
stage.addEventListener("pointerleave", resetTilt);
tilt.addEventListener("change", resetTilt);

const greeting = required(document.querySelector<HTMLImageElement>(".source img"));
const observer = new IntersectionObserver(
  ([entry]) => {
    if (entry.intersectionRatio < 0.5) return;
    greeting.src = "/brand/loopi.svg#wave";
    observer.disconnect();
  },
  { threshold: 0.5 },
);
observer.observe(greeting);
