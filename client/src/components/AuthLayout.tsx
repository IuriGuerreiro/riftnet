import type { ReactNode } from "react";

import { RiftnetMark } from "@/components/brand/RiftnetMark";
import { Wordmark } from "@/components/brand/Wordmark";

export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-full flex-col items-center gap-8 justify-center bg-[radial-gradient(ellipse_at_top,var(--color-surface-3),var(--color-surface-0)_70%)] p-4">
      <div className="flex flex-col items-center gap-3">
        <RiftnetMark className="size-14" />
        <Wordmark className="text-xl" />
      </div>
      {children}
    </div>
  );
}
