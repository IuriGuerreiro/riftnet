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

const Layout = defineComponent(() => {
  let zoom: ReturnType<typeof mediumZoom> | undefined;
  onContentUpdated(() => {
    zoom?.detach();
    zoom = mediumZoom(".vp-doc img", { background: "#0f0a1f", margin: 12 });
    for (const image of zoom.getImages()) {
      image.tabIndex = 0;
      image.setAttribute("role", "button");
      image.setAttribute("aria-label", `Enlarge ${image.getAttribute("alt")}`);
      image.onkeydown = (event) => {
        if (!event.repeat && (event.key === "Enter" || event.key === " ")) {
          event.preventDefault();
          image.click();
        }
      };
    }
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
