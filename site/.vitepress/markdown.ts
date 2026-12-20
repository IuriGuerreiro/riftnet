import { posix } from "node:path";

import type { MarkdownOptions } from "vitepress";

import { site } from "../src/config";
import { isPublished } from "./published";

const EXTERNAL = /^([a-z]+:|\/|#)/i;

function docsLink(href: string, page: string) {
  if (EXTERNAL.test(href)) return href;
  const [path = "", hash] = href.split("#");
  const target = posix.join(posix.dirname(page), path);
  const suffix = hash ? `#${hash}` : "";
  if (target.startsWith("../") || !isPublished(target)) {
    return `${site.GITHUB_URL}/blob/main/${posix.join("docs", target)}${suffix}`;
  }
  return `/${target.replace(/README\.md$/, "index.md")}${suffix}`;
}

function githubSlug(heading: string) {
  return heading
    .trim()
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}\s_-]/gu, "")
    .replaceAll(/\s/g, "-");
}

export const markdown: MarkdownOptions = {
  anchor: { slugify: githubSlug },
  image: { lazyLoading: true },
  config: (md) => {
    md.core.ruler.push("docs-links", ({ tokens, env }) => {
      const { relativePath } = env as { relativePath: string };
      for (const token of tokens.flatMap(({ children }) => children ?? [])) {
        const href = token.type === "link_open" && token.attrGet("href");
        if (href) token.attrSet("href", docsLink(href, relativePath));
      }
    });

    md.core.ruler.push("table-labels", ({ tokens }) => {
      let headings: string[] = [];
      let column = 0;
      for (const [index, token] of tokens.entries()) {
        if (token.type === "thead_open") headings = [];
        if (token.type === "th_open") headings.push(tokens[index + 1].content);
        if (token.type === "tr_open") column = 0;
        if (token.type === "td_open" && headings.length >= 3) {
          token.attrSet("data-label", headings[column++]);
        }
      }
    });

    const { fence } = md.renderer.rules;
    md.renderer.rules.fence = (tokens, index, options, env, self) => {
      const { info, content } = tokens[index];
      if (info.trim() === "mermaid") return `<Mermaid code="${encodeURIComponent(content)}" />`;
      return fence?.(tokens, index, options, env, self) ?? "";
    };
  },
};
