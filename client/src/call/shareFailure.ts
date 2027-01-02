const CANCELLED = ["AbortError", "NotAllowedError"];

export function shareFailure(error: unknown, desktopFailure: string | null): string | null {
  if (desktopFailure === "portal")
    return "Your system's screen picker didn't open. Install xdg-desktop-portal and the package for your desktop, then try again.";
  if (desktopFailure) return "Riftnet couldn't read your screen. Try again.";
  if (error instanceof DOMException && CANCELLED.includes(error.name)) return null;
  return "Couldn't start screen sharing. Try again.";
}
