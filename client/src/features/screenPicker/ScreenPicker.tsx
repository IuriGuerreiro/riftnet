import { AppWindow, Monitor } from "lucide-react";
import { useEffect, useState } from "react";

import { Button, Modal } from "@/components/form";
import { cn } from "@/lib/utils";

import { StreamQualityButton } from "../../call/StreamQualityMenu";
import { invoke, isDesktop, listen } from "../../platform/desktop";
import { type PickRequest, type ThumbnailUpdate, withThumbnails } from "./pickerState";

function choose(requestId: string, sourceId: string | null) {
  void invoke("display_media_choose", { requestId, sourceId }).catch(() => {});
}

export function ScreenPicker() {
  const [request, setRequest] = useState<PickRequest | null>(null);
  const [tab, setTab] = useState<"screen" | "window">("screen");
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    if (!isDesktop) return;
    let off: (() => void) | undefined;
    let cancelled = false;
    void listen("display-media://pick", (payload) => {
      const next = payload as PickRequest;
      setRequest((prev) => {
        if (prev) choose(prev.requestId, null);
        return next;
      });
      const first = next.sources.find((s) => s.kind === "screen") ?? next.sources[0];
      setTab(first?.kind ?? "screen");
      setSelected(first?.id ?? null);
    }).then((o) => {
      if (cancelled) o();
      else off = o;
    });
    let offThumbs: (() => void) | undefined;
    void listen("display-media://thumbnails", (payload) => {
      setRequest((prev) => (prev ? withThumbnails(prev, payload as ThumbnailUpdate) : prev));
    }).then((o) => {
      if (cancelled) o();
      else offThumbs = o;
    });
    let offCancel: (() => void) | undefined;
    void listen("display-media://cancel", (payload) => {
      const { requestId } = payload as { requestId: string };
      setRequest((prev) => (prev?.requestId === requestId ? null : prev));
    }).then((o) => {
      if (cancelled) o();
      else offCancel = o;
    });
    return () => {
      cancelled = true;
      off?.();
      offThumbs?.();
      offCancel?.();
    };
  }, []);

  if (!request) return null;

  const close = (sourceId: string | null) => {
    choose(request.requestId, sourceId);
    setRequest(null);
  };
  const shown = request.sources.filter((s) => s.kind === tab);
  const counts = {
    screen: request.sources.filter((s) => s.kind === "screen").length,
    window: request.sources.filter((s) => s.kind === "window").length,
  };

  return (
    <Modal
      open
      wide
      title="Share your screen"
      onClose={() => {
        close(null);
      }}
      footer={
        <>
          <div className="mr-auto flex flex-wrap items-center gap-3">
            <StreamQualityButton />
            {request.audio && (
              <span className="text-sm text-muted-foreground">System audio is included.</span>
            )}
          </div>
          <Button
            variant="ghost"
            onClick={() => {
              close(null);
            }}
          >
            Cancel
          </Button>
          <Button
            disabled={!selected}
            onClick={() => {
              close(selected);
            }}
          >
            Share
          </Button>
        </>
      }
    >
      <div role="tablist" className="flex gap-2">
        {(["screen", "window"] as const).map((kind) => (
          <Button
            key={kind}
            role="tab"
            aria-selected={tab === kind}
            variant={tab === kind ? "secondary" : "ghost"}
            disabled={counts[kind] === 0}
            onClick={() => {
              setTab(kind);
              setSelected(request.sources.find((s) => s.kind === kind)?.id ?? null);
            }}
          >
            {kind === "screen" ? "Screens" : "Windows"} ({counts[kind]})
          </Button>
        ))}
      </div>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {shown.map((s) => (
          <li key={s.id}>
            <button
              type="button"
              aria-pressed={selected === s.id}
              onClick={() => {
                setSelected(s.id);
              }}
              onDoubleClick={() => {
                close(s.id);
              }}
              className={cn(
                "flex w-full flex-col gap-1 rounded-md border-2 p-1.5 text-left transition-colors",
                selected === s.id
                  ? "border-primary bg-accent"
                  : "border-transparent hover:bg-accent/60",
              )}
            >
              <span className="flex aspect-video w-full items-center justify-center overflow-hidden rounded bg-muted">
                {s.thumbnail ? (
                  <img src={s.thumbnail} alt="" className="h-full w-full object-contain" />
                ) : s.kind === "screen" ? (
                  <Monitor className="size-8 text-muted-foreground" />
                ) : (
                  <AppWindow className="size-8 text-muted-foreground" />
                )}
              </span>
              <span className="flex min-w-0 items-center gap-1.5 text-sm">
                {s.icon && <img src={s.icon} alt="" className="size-4 shrink-0" />}
                <span className="truncate">{s.name}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
