import { defineComponent, h, onMounted, ref, useId } from "vue";

export const Mermaid = defineComponent({
  props: { code: { type: String, required: true } },
  setup(props) {
    const id = `mermaid-${useId()}`;
    const svg = ref("");
    const expanded = ref(false);
    onMounted(async () => {
      const { default: mermaid } = await import("mermaid");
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
      svg.value = (await mermaid.render(id, decodeURIComponent(props.code))).svg;
    });
    return () => [
      h(
        "button",
        {
          class: "diagram-toggle",
          type: "button",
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
        innerHTML: svg.value,
      }),
    ];
  },
});
