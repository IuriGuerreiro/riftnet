import { Outlet } from "@tanstack/react-router";

import { DesktopUpdateBanner } from "../features/updates/DesktopUpdates";

export function RootLayout() {
  return (
    <div className="flex h-full flex-col bg-background text-foreground">
      <DesktopUpdateBanner />
      <div className="min-h-0 flex-1">
        <Outlet />
      </div>
    </div>
  );
}
