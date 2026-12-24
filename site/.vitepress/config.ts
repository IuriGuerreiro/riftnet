import { readdirSync, readFileSync } from "node:fs";
import { basename, posix } from "node:path";
import { fileURLToPath } from "node:url";

import { defineConfig } from "vitepress";

import { site } from "../src/config";
import { markdown } from "./markdown";
import { isPublished } from "./published";

const DOCS = new URL("../../docs/", import.meta.url);
const DOCS_PATH = fileURLToPath(DOCS).replaceAll("\\", "/");

function sections(folder: string, groups: Record<string, string[]>) {
  const pages = readdirSync(new URL(folder, DOCS))
    .filter((file) => file.endsWith(".md") && file !== "README.md")
    .map((file) => posix.join(folder, file))
    .filter(isPublished)
    .map((path) => {
      const title = /^# (.+)$/m.exec(readFileSync(new URL(path, DOCS), "utf8"))?.[1];
      const slug = basename(path, ".md");
      return { slug, text: title ?? slug, link: `/${folder}/${slug}` };
    })
    .sort((a, b) => a.text.localeCompare(b.text));

  if (folder === "features")
    pages.unshift({ slug: "index", text: "Feature map", link: "/features/" });
  const remaining = new Map(pages.map(({ slug, text, link }) => [slug, { text, link }]));
  const result = Object.entries(groups).map(([text, slugs]) => {
    const items = slugs.flatMap((slug) => {
      const page = remaining.get(slug);
      remaining.delete(slug);
      return page ? [page] : [];
    });
    return {
      text,
      items,
      collapsed: !slugs.includes("index") && !slugs.includes("bots"),
    };
  });
  if (remaining.size) {
    result.push({
      text: folder === "features" ? "More guides" : "More architecture",
      items: [...remaining.values()],
      collapsed: false,
    });
  }
  return result;
}

export default defineConfig({
  title: "Riftnet Docs",
  description: "How to use Riftnet, write bots for it, and how it is built.",
  base: "/docs/",
  srcDir: "../docs",
  outDir: "dist/docs",
  cleanUrls: true,
  appearance: "force-dark",
  srcExclude: readdirSync(DOCS, { recursive: true, encoding: "utf8" })
    .map((path) => path.replaceAll("\\", "/"))
    .filter((path) => path.endsWith(".md") && !isPublished(path)),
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
  transformPageData({ filePath, frontmatter }) {
    if (filePath === "README.md") {
      Object.assign(frontmatter, { pageClass: "docs-home", aside: false, next: false });
    }
  },
  themeConfig: {
    siteTitle: "Riftnet",
    sidebarMenuLabel: "Browse docs",
    logoLink: { link: "/", target: "_self" },
    nav: [
      { text: "Guides", link: "/features/", activeMatch: "/features/(?!bot)" },
      { text: "Bots", link: "/features/bots", activeMatch: "/features/bot" },
      { text: "Architecture", link: "/architecture/overview", activeMatch: "/architecture/" },
    ],
    sidebar: [
      ...sections("features", {
        "Get started": ["index", "auth", "profiles", "friends"],
        "Chat and calls": ["calls", "messaging", "servers", "attachments"],
        "App settings": ["desktop", "notifications", "safety"],
        Bots: ["bots", "bot-guides", "bot-sdk"],
      }),
      ...sections("architecture", {
        Architecture: [
          "overview",
          "tech-stack",
          "frontend",
          "backend",
          "protocol",
          "identity-auth",
          "observability",
        ],
        "Messaging and media": ["messaging", "dms", "calls", "voice-video", "files"],
        "User services": ["friends", "presence", "profiles", "user-settings"],
      }),
    ],
    outline: [2, 3],
    search: { provider: "local" },
    socialLinks: [{ icon: "github", link: site.GITHUB_URL }],
    editLink: { pattern: `${site.GITHUB_URL}/edit/main/docs/:path`, text: "Edit this page" },
  },
});
