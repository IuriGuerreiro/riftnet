import { type LucideIcon, X } from "lucide-react";
import { Dialog } from "radix-ui";
import type { KeyboardEventHandler, ReactNode } from "react";

import { cn } from "@/lib/utils";

export const navItemClass =
  "flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-brand";

export function SettingsFrame<Tab extends string>({
  title,
  nav,
  tab,
  onTab,
  onClose,
  onKeyDown,
  footer,
  fill = false,
  children,
}: {
  title: string;
  nav: [string, [Tab, LucideIcon][]][];
  tab: Tab;
  onTab: (tab: Tab) => void;
  onClose: () => void;
  onKeyDown?: KeyboardEventHandler;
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
          onKeyDown={onKeyDown}
          className="animate-in fade-in zoom-in-[0.98] fixed top-1/2 left-1/2 z-50 flex h-[min(790px,calc(100dvh-3rem))] w-[min(1080px,calc(100vw-2rem))] max-md:flex-col max-sm:h-dvh max-sm:w-screen max-sm:rounded-none -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-2xl border border-white/[0.06] bg-background shadow-2xl shadow-black/60 outline-none duration-150"
        >
          <nav
            aria-label={title}
            className="flex shrink-0 flex-col bg-ink p-3 max-md:border-b max-md:border-white/[0.04] max-md:p-2 md:w-48 lg:w-56"
          >
            <p className="px-2.5 py-3 font-display text-lg font-medium max-md:hidden">{title}</p>
            <div className="min-h-0 flex-1 overflow-y-auto max-md:flex max-md:gap-1 max-md:overflow-x-auto">
              {nav.map(([group, tabs]) => (
                <div key={group} className="max-md:contents md:space-y-1 md:pt-4">
                  <p className="truncate px-2.5 pb-1 text-[11px] font-semibold tracking-wider text-muted-foreground max-md:hidden">
                    {group}
                  </p>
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
                          ? "bg-brand/15 font-semibold text-foreground [&_svg]:text-brand-text"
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
            <header className="flex h-15 shrink-0 items-center gap-2 border-b border-border/60 px-5 max-md:h-12 md:px-8">
              <Dialog.Title className="min-w-0 flex-1 truncate font-display text-lg font-medium">
                {tab}
              </Dialog.Title>
              <Dialog.Close
                aria-label="Close settings"
                className="grid size-8 place-items-center rounded-lg hover:bg-surface-2"
              >
                <X className="size-4" />
              </Dialog.Close>
            </header>
            <div key={tab} className="min-h-0 flex-1 overflow-y-auto px-5 py-6 md:px-8">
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
