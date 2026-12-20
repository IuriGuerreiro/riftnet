import type { CSSProperties } from "react";

import { useActivity } from "@/stores/activity";

export function useActivityOf(userId: string | bigint | undefined) {
  return useActivity((s) => (userId === undefined ? undefined : s.byId[userId.toString()]));
}

export function bannerStyle(
  banner: string | null,
  accent: string | null,
  fadeTo = "var(--popover)",
): CSSProperties {
  if (banner)
    return {
      background: `linear-gradient(180deg, transparent 55%, ${fadeTo} 100%), center / cover url("${banner}")`,
    };
  const tint = accent ?? "var(--rift-violet)";
  return {
    background: `linear-gradient(180deg, color-mix(in srgb, ${tint} 45%, ${fadeTo}) 0%, ${fadeTo} 100%)`,
  };
}
