import type { Mermaid as MermaidApi } from "mermaid";
import { defineComponent, h, onMounted, ref, useId } from "vue";

let loaded: Promise<MermaidApi> | undefined;

function loadMermaid() {
  loaded ??= import("mermaid").then(({ default: mermaid }) => {
    mermaid.initialize({
      startOnLoad: false,
      theme: "base",
      flowchart: { useMaxWidth: false },
      sequence: { useMaxWidth: false },
      state: { useMaxWidth: false },
      themeVariables: {
        darkMode: true,
        fontFamily: "Figtree Variable, sans-serif",
        background: "#191130",
        primaryColor: "#352262",
        primaryTextColor: "#faf8ff",
        primaryBorderColor: "#a98aff",
        secondaryColor: "#542451",
        tertiaryColor: "#24183f",
        lineColor: "#c9b5ff",
        actorLineColor: "#876fbc",
        signalColor: "#ff92df",
        signalTextColor: "#faf8ff",
        noteBkgColor: "#542451",
        noteTextColor: "#faf8ff",
        edgeLabelBackground: "#191130",
      },
    });
    return mermaid;
  });
  return loaded;
}

export const Mermaid = defineComponent({
  props: { code: { type: String, required: true } },
  setup(props) {
    const id = `mermaid-${useId()}`;
    const code = decodeURIComponent(props.code);
    const svg = ref("");
    const failed = ref(false);
    const expanded = ref(false);
    onMounted(async () => {
      try {
        const mermaid = await loadMermaid();
        svg.value = (await mermaid.render(id, code)).svg;
      } catch {
        failed.value = true;
      }
    });
    return () => {
      if (failed.value) return h("pre", { class: "mermaid-fallback" }, h("code", code));
      return [
        svg.value &&
          h(
            "button",
            {
              class: "diagram-toggle",
              type: "button",
              "aria-expanded": expanded.value,
              onClick: () => {
                expanded.value = !expanded.value;
              },
            },
            expanded.value ? "Fit to width" : "Enlarge diagram",
          ),
        h("div", {
          class: ["mermaid-diagram", { expanded: expanded.value }],
          tabindex: 0,
          role: "region",
          "aria-label": "Diagram",
          "aria-busy": !svg.value,
          innerHTML: svg.value,
        }),
      ];
    };
  },
});
