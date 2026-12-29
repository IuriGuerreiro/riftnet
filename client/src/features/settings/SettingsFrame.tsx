import { type LucideIcon, X } from "lucide-react";
import { Dialog } from "radix-ui";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export const navItemClass =
  "flex h-8 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-brand";

export function SettingsFrame<Tab extends string>({
  title,
  nav,
  tab,
  onTab,
  onClose,
  footer,
  fill = false,
  children,
}: {
  title: string;
  nav: [string, [Tab, LucideIcon][]][];
  tab: Tab;
  onTab: (tab: Tab) => void;
  onClose: () => void;
  footer?: ReactNode;
  fill?: boolean;
  children: ReactNode;
}) {
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="animate-in fade-in fixed inset-0 z-50 bg-black/55 backdrop-blur-md duration-150" />
        <Dialog.Content
          aria-describedby={undefined}
          className="animate-in fade-in zoom-in-[0.98] fixed top-1/2 left-1/2 z-50 flex h-[min(860px,calc(100vh-3rem))] w-[min(1160px,calc(100vw-2rem))] max-md:flex-col -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-2xl border border-white/[0.06] bg-background shadow-2xl shadow-black/60 outline-none duration-150"
        >
          <nav
            aria-label={title}
            className="flex shrink-0 flex-col bg-ink p-2 max-md:border-b max-md:border-white/[0.04] md:w-56"
          >
            <div className="min-h-0 flex-1 overflow-y-auto max-md:flex max-md:gap-1 max-md:overflow-x-auto">
              {nav.map(([group, tabs]) => (
                <div key={group} className="md:pt-3 max-md:contents">
                  <p className="px-2.5 pb-1 text-xs text-muted-foreground max-md:hidden">{group}</p>
                  {tabs.map(([t, Icon]) => (
                    <button
                      key={t}
                      type="button"
                      aria-current={tab === t ? "page" : undefined}
                      onClick={() => onTab(t)}
                      className={cn(
                        navItemClass,
                        "max-md:w-auto max-md:shrink-0",
                        tab === t
                          ? "bg-brand/15 font-medium text-foreground"
                          : "text-muted-foreground hover:bg-surface-1 hover:text-foreground",
                      )}
                    >
                      <Icon className="size-4 shrink-0" />
                      <span className="truncate">{t}</span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
            {footer}
          </nav>
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <header className="flex h-12 shrink-0 items-center gap-2 border-b border-white/[0.04] px-4 text-sm">
              <Dialog.Title className="flex min-w-0 flex-1 gap-2 truncate text-sm font-medium">
                <span className="text-muted-foreground max-md:hidden">{title}</span>
                <span className="text-surface-4 max-md:hidden">/</span>
                {tab}
              </Dialog.Title>
              <Dialog.Close
                aria-label="Close settings"
                className="grid size-8 place-items-center rounded-lg hover:bg-surface-2"
              >
                <X className="size-4" />
              </Dialog.Close>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 md:px-8">
              <div className={cn("mx-auto max-w-3xl", fill && "flex min-h-full flex-col")}>
                {children}
              </div>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
