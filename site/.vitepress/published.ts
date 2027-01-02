const PUBLISHED = ["README.md", "features/", "architecture/"];
const HIDDEN = ["architecture/deployment.md"];

export function isPublished(path: string) {
  return (
    path.endsWith(".md") &&
    PUBLISHED.some((shown) => (shown.endsWith("/") ? path.startsWith(shown) : path === shown)) &&
    !HIDDEN.includes(path)
  );
}
