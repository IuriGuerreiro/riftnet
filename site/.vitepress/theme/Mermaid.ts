import { defineComponent, h, onMounted, ref, useId } from "vue";

export const Mermaid = defineComponent({
  props: { code: { type: String, required: true } },
  setup(props) {
    const id = `mermaid-${useId()}`;
    const svg = ref("");
    onMounted(async () => {
      const { default: mermaid } = await import("mermaid");
      mermaid.initialize({
        startOnLoad: false,
        theme: "dark",
        themeVariables: { fontFamily: "Figtree Variable, sans-serif" },
      });
      svg.value = (await mermaid.render(id, decodeURIComponent(props.code))).svg;
    });
    return () => h("div", { class: "mermaid-diagram", innerHTML: svg.value });
  },
});
