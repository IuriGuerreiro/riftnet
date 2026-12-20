const sets = ["fluent-3d", "fluent-flat", "twemoji", "openmoji", "native"] as const;
type EmojiSet = (typeof sets)[number];

function savedSet(): EmojiSet {
  try {
    const saved = localStorage.getItem("riftnet.emojiSet");
    return sets.find((set) => set === saved) ?? "fluent-3d";
  } catch {
    return "fluent-3d";
  }
}

export const emojiSet = savedSet();

const CDN = "https://cdn.jsdelivr.net";

export function codepoints(unicode: string): string[] {
  return Array.from(unicode, (c) => (c.codePointAt(0) ?? 0).toString(16));
}

export function emojiUrl(set: EmojiSet, unicode: string, hexcode: string): string | null {
  const cps = codepoints(unicode);
  switch (set) {
    case "fluent-3d":
      return `${CDN}/npm/@lobehub/fluent-emoji-3d@1.1.0/assets/${cps.join("-")}.webp`;
    case "fluent-flat":
      return `${CDN}/npm/@lobehub/fluent-emoji-flat@1.1.0/assets/${cps.join("-")}.svg`;
    case "twemoji": {
      const parts = cps.includes("200d") ? cps : cps.filter((c) => c !== "fe0f");
      return `${CDN}/gh/jdecked/twemoji@15.1.0/assets/svg/${parts.join("-")}.svg`;
    }
    case "openmoji":
      return `${CDN}/npm/openmoji@17.0.0/color/svg/${hexcode.toUpperCase()}.svg`;
    default:
      return null;
  }
}
