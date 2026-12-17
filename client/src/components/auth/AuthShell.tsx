import type { ReactNode } from "react";

import { Lockup } from "@/components/brand/Lockup";

import { BrandPanel } from "./BrandPanel";

const YEAR = new Date().getFullYear();

export function AuthShell({
  title,
  subtitle,
  footer,
  children,
}: {
  title: string;
  subtitle: string;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="access-shell grid lg:grid-cols-[minmax(26rem,0.9fr)_minmax(0,1.1fr)]">
      <main className="access-main flex min-w-0 flex-col px-5 py-5 sm:px-8 sm:py-8 lg:px-10">
        <Lockup />
        <div className="flex flex-1 items-center justify-center py-8 sm:py-12">
          <div className="access-card animate-in fade-in slide-in-from-bottom-2 w-full max-w-md duration-500">
            <h1 className="text-3xl leading-tight font-semibold tracking-tight sm:text-4xl">
              {title}
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">{subtitle}</p>
            <div className="mt-8">{children}</div>
            {footer !== undefined && (
              <div className="mt-7 border-t border-border pt-5 text-center text-sm text-muted-foreground">
                {footer}
              </div>
            )}
          </div>
        </div>
        <p className="text-xs text-muted-foreground/70">© {YEAR} Riftnet</p>
      </main>
      <div className="hidden p-4 pl-0 lg:flex xl:p-6 xl:pl-0">
        <BrandPanel className="flex flex-1" />
      </div>
    </div>
  );
}
