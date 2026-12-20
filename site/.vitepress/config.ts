import { readdirSync, readFileSync } from "node:fs";
import { basename, posix } from "node:path";
import { fileURLToPath } from "node:url";

import { defineConfig } from "vitepress";

import { site } from "../src/config";
import { markdown } from "./markdown";
import { isPublished, UNPUBLISHED } from "./published";

const DOCS = new URL("../../docs/", import.meta.url);
const DOCS_PATH = fileURLToPath(DOCS).replaceAll("\\", "/");

function pagesIn(folder: string) {
  return readdirSync(new URL(folder, DOCS))
    .filter((file) => file.endsWith(".md") && file !== "README.md")
    .map((file) => posix.join(folder, file))
    .filter(isPublished)
    .map((path) => {
      const title = /^# (.+)$/m.exec(readFileSync(new URL(path, DOCS), "utf8"))?.[1];
      return { text: title ?? basename(path, ".md"), link: `/${path.replace(/\.md$/, "")}` };
    })
    .sort((a, b) => a.text.localeCompare(b.text));
}

export default defineConfig({
  title: "Riftnet Docs",
  description: "How to use Riftnet, write bots for it, and how it is built.",
  base: "/docs/",
  srcDir: "../docs",
  outDir: "dist/docs",
  cleanUrls: true,
  appearance: "force-dark",
  srcExclude: UNPUBLISHED.map((path) => (path.endsWith("/") ? `${path}**` : path)),
  rewrites: { "README.md": "index.md", ":folder/README.md": ":folder/index.md" },
  head: [
    ["link", { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" }],
    ["meta", { name: "theme-color", content: "#0f0a1f" }],
  ],
  markdown,
  vite: {
    plugins: [
      {
        name: "vue-from-site",
        enforce: "pre",
        resolveId(source, importer, options) {
          if (!/^vue(\/|$)/.test(source) || !importer?.startsWith(DOCS_PATH)) return null;
          return this.resolve(source, fileURLToPath(import.meta.url), options);
        },
      },
    ],
  },
  themeConfig: {
    siteTitle: "Riftnet Docs",
    logoLink: { link: "/", target: "_self" },
    nav: [
      { text: "Guides", link: "/features/", activeMatch: "/features/(?!bot)" },
      { text: "Bots", link: "/features/bot-sdk", activeMatch: "/features/bot" },
      { text: "How it's built", link: "/architecture/overview", activeMatch: "/architecture/" },
    ],
    sidebar: [
      {
        text: "Guides",
        items: [{ text: "Feature map", link: "/features/" }, ...pagesIn("features/")],
      },
      { text: "How it's built", items: pagesIn("architecture/") },
    ],
    outline: [2, 3],
    search: { provider: "local" },
    socialLinks: [{ icon: "github", link: site.GITHUB_URL }],
    editLink: { pattern: `${site.GITHUB_URL}/edit/main/docs/:path`, text: "Edit this page" },
  },
});
