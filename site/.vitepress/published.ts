export const UNPUBLISHED = ["brand/", "product/", "decisions.md", "architecture/deployment.md"];

export function isPublished(path: string) {
  return path.endsWith(".md") && !UNPUBLISHED.some((hidden) => path.startsWith(hidden));
}
