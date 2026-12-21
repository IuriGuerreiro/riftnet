import "@fontsource-variable/figtree";
import "@fontsource-variable/jetbrains-mono";
import "@fontsource-variable/rubik";
import "./theme.css";

import mediumZoom from "medium-zoom";
import { onContentUpdated, type Theme, withBase } from "vitepress";
import DefaultTheme from "vitepress/theme-without-fonts";
import { defineComponent, h, onUnmounted } from "vue";

import mark from "../../public/brand/riftnet-mark.svg";
import { Mermaid } from "./Mermaid";

function pressable(element: HTMLElement, label: string, press: () => void) {
  element.tabIndex = 0;
  element.setAttribute("role", "button");
  element.setAttribute("aria-label", label);
  element.onkeydown = (event) => {
    if (!event.repeat && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      press();
    }
  };
}

const Layout = defineComponent(() => {
  let zoom: ReturnType<typeof mediumZoom> | undefined;
  onContentUpdated(() => {
    zoom?.detach();
    const current = mediumZoom(".vp-doc img", { background: "#0f0a1f", margin: 12 });
    zoom = current;
    for (const image of current.getImages()) {
      const alt = image.getAttribute("alt");
      pressable(image, alt ? `Enlarge ${alt}` : "Enlarge image", () => image.click());
    }
    current.on("opened", () => {
      const opened = document.querySelector<HTMLElement>(".medium-zoom-image--opened");
      if (!opened) return;
      pressable(opened, "Close image", () => void current.close());
      opened.focus();
    });
    current.on("closed", (event) => {
      if (event.target instanceof HTMLElement) event.target.focus();
    });
  });
  onUnmounted(() => zoom?.detach());
  return () =>
    h(DefaultTheme.Layout, null, {
      "nav-bar-content-before": () => h("a", { class: "docs-link", href: withBase("/") }, "Docs"),
      "nav-bar-title-before": () => h("img", { class: "brand-mark", src: mark, alt: "" }),
    });
});

export default {
  extends: DefaultTheme,
  Layout,
  enhanceApp: ({ app }) => {
    app.component("Mermaid", Mermaid);
  },
} satisfies Theme;
