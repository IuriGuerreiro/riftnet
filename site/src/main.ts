import "@fontsource-variable/rubik";
import "@fontsource-variable/figtree";
import "./styles.css";
import "./stream-demo";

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
