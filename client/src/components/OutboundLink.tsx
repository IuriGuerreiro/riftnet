import { ExternalLink, Globe } from "lucide-react";
import { type ComponentProps, type MouseEvent, useState } from "react";

import { platform } from "@/platform";

import { SafetyWarning } from "./SafetyWarning";

type LinkProps = Pick<ComponentProps<"a">, "className" | "aria-label" | "title" | "children"> & {
  href: string;
};

export function OutboundLink({ href, ...props }: LinkProps) {
  const [trigger, setTrigger] = useState<HTMLAnchorElement | null>(null);
  const url = URL.parse(href, platform.webUrl);
  if (!url || (url.protocol !== "https:" && url.protocol !== "http:")) return props.children;
  const external = url.origin !== platform.webUrl;

  function warn(event: MouseEvent<HTMLAnchorElement>) {
    if (!external || event.button > 1) return;
    event.preventDefault();
    setTrigger(event.currentTarget);
  }

  return (
    <>
      <a
        {...props}
        href={url.href}
        target="_blank"
        rel="noreferrer noopener"
        draggable={external ? false : undefined}
        aria-haspopup={external ? "dialog" : undefined}
        onClick={warn}
        onAuxClick={warn}
        onContextMenu={(event) => {
          if (external) event.nativeEvent.preventDefault();
        }}
      />
      {trigger && (
        <SafetyWarning
          title="Leaving Riftnet"
          description="This link opens a website outside Riftnet. Check the address and only continue if you trust the site."
          trigger={trigger}
          onClose={() => setTrigger(null)}
          onConfirm={() => window.open(url.href, "_blank", "noopener,noreferrer")}
          action={
            <>
              <ExternalLink />
              Open link
            </>
          }
        >
          <Globe className="size-5 shrink-0" />
          <div dir="ltr" className="min-w-0 [overflow-wrap:anywhere]">
            <p className="text-sm font-semibold text-foreground">{url.host}</p>
            <p className="mt-0.5 max-h-24 overflow-y-auto text-xs text-muted-foreground">
              {url.href}
            </p>
          </div>
        </SafetyWarning>
      )}
    </>
  );
}
