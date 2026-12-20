import "@fontsource-variable/figtree";
import "@fontsource-variable/jetbrains-mono";
import "@fontsource-variable/rubik";
import "./theme.css";

import mediumZoom from "medium-zoom";
import { type Theme, useRoute } from "vitepress";
import DefaultTheme from "vitepress/theme-without-fonts";
import { defineComponent, h, nextTick, onMounted, watch } from "vue";

import mark from "../../public/brand/riftnet-mark.svg";
import { Mermaid } from "./Mermaid";

const Layout = defineComponent(() => {
  const route = useRoute();
  const zoom = () => {
    mediumZoom(".vp-doc img", { background: "#0f0a1f", margin: 24 });
  };
  onMounted(zoom);
  watch(
    () => route.path,
    () => nextTick(zoom),
  );
  return () =>
    h(DefaultTheme.Layout, null, {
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
