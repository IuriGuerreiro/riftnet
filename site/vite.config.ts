import { defineConfig } from "vite";

import { site } from "./src/config";

export default defineConfig({
  server: { proxy: { "/docs": { target: "http://localhost:5180", ws: true } } },
  build: { rollupOptions: { input: ["index.html", "privacy.html"] } },
  plugins: [
    {
      name: "site-config",
      transformIndexHtml: (html) =>
        html.replaceAll(/\{\{(\w+)\}\}/g, (match, key: string) => {
          if (!(key in site)) throw new Error(`Unknown config key in HTML: ${key}`);
          return site[key as keyof typeof site];
        }),
    },
  ],
});
