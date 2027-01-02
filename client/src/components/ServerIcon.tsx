import { toneFor } from "@riftnet/client-shared/tone";

import { useServerImage } from "@/api/server-images";
import { cn } from "@/lib/utils";

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? "")
    .join("") || "?";

export function ServerIcon({
  id,
  name,
  hash,
  size = 40,
  active = false,
  className,
}: {
  id: string;
  name: string;
  hash?: string | null;
  size?: number;
  active?: boolean;
  className?: string;
}) {
  const image = useServerImage(id, "icon", hash);
  const tone = toneFor(id);
  return (
    <span
      className={cn(
        "relative grid shrink-0 place-items-center overflow-hidden font-display font-bold ring-1 ring-white/[0.09] ring-inset select-none",
        "transition-[border-radius] duration-150",
        active ? "rounded-[28%]" : "rounded-[35%] group-hover/tile:rounded-[28%]",
        className,
      )}
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.31),
        background: tone.bg,
        color: tone.fg,
      }}
    >
      {image.src ? (
        <img {...image} alt="" className="size-full object-cover" />
      ) : (
        <span className="tracking-tight">{initials(name)}</span>
      )}
    </span>
  );
}
