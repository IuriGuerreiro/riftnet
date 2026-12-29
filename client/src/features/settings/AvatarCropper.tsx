import { useLayoutEffect, useRef, useState } from "react";

import { Button, ErrorText } from "@/components/form";

const initial = { x: 0, y: 0, zoom: 1 };

export function AvatarCropper({
  src,
  kind = "avatar",
  busy,
  onSave,
  onCancel,
}: {
  src: string;
  kind?: "avatar" | "icon";
  busy: boolean;
  onSave: (blob: Blob) => void;
  onCancel: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [crop, setCrop] = useState(initial);
  const [encoding, setEncoding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const locked = busy || encoding;
  const width = image?.naturalWidth ?? 1;
  const height = image?.naturalHeight ?? 1;
  const side = Math.min(width, height) / crop.zoom;

  function adjust(x: number, y: number, zoom = crop.zoom) {
    const size = Math.min(width, height) / zoom;
    function limit(value: number, extent: number) {
      const bound = (extent - size) / 2;
      return Math.max(-bound, Math.min(bound, value));
    }
    setCrop({ x: limit(x, width), y: limit(y, height), zoom });
  }

  useLayoutEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!context || !image) return;
    context.clearRect(0, 0, 512, 512);
    context.imageSmoothingQuality = "high";
    context.drawImage(
      image,
      (width - side) / 2 + crop.x,
      (height - side) / 2 + crop.y,
      side,
      side,
      0,
      0,
      512,
      512,
    );
  }, [image, width, height, side, crop]);

  function save() {
    if (!canvas.current || !image || locked) return;
    setEncoding(true);
    setError(null);
    canvas.current.toBlob((blob) => {
      setEncoding(false);
      if (blob) onSave(blob);
      else setError("Could not prepare this image. Try another image.");
    }, "image/png");
  }

  return (
    <div className="w-full max-w-xs space-y-3">
      <img
        hidden
        src={src}
        alt=""
        onLoad={(event) => setImage(event.currentTarget)}
        onError={() => setError("Could not open this image. Try another file.")}
      />
      {image && (
        <>
          <canvas
            ref={canvas}
            width={512}
            height={512}
            tabIndex={0}
            aria-label={`${kind === "icon" ? "Server icon" : "Avatar"} crop. Drag or use arrow keys to move the image.`}
            className={`mx-auto block aspect-square w-full max-w-56 cursor-grab touch-none bg-muted ring-2 ring-border focus-visible:ring-primary active:cursor-grabbing ${kind === "icon" ? "rounded-[28%]" : "rounded-full"}`}
            onPointerDown={(event) => {
              if (locked || event.button !== 0 || !event.isPrimary) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
            }}
            onLostPointerCapture={() => {
              drag.current = null;
            }}
            onPointerMove={(event) => {
              const start = drag.current;
              if (locked || start?.id !== event.pointerId) return;
              const scale = side / event.currentTarget.getBoundingClientRect().width;
              adjust(
                crop.x - (event.clientX - start.x) * scale,
                crop.y - (event.clientY - start.y) * scale,
              );
              start.x = event.clientX;
              start.y = event.clientY;
            }}
            onKeyDown={(event) => {
              if (locked) return;
              const step = side / 50;
              switch (event.key) {
                case "ArrowLeft":
                  adjust(crop.x + step, crop.y);
                  break;
                case "ArrowRight":
                  adjust(crop.x - step, crop.y);
                  break;
                case "ArrowUp":
                  adjust(crop.x, crop.y + step);
                  break;
                case "ArrowDown":
                  adjust(crop.x, crop.y - step);
                  break;
                default:
                  return;
              }
              event.preventDefault();
            }}
          />
          <p className="text-center text-xs text-muted-foreground">
            Drag or use arrow keys to reposition
          </p>
          <label className="flex items-center gap-3 text-sm">
            Zoom
            <input
              type="range"
              min={1}
              max={5}
              step={0.01}
              value={crop.zoom}
              disabled={locked}
              className="min-w-0 flex-1 accent-primary"
              onChange={(event) => adjust(crop.x, crop.y, event.target.valueAsNumber)}
            />
            <span className="w-10 text-right tabular-nums">{Math.round(crop.zoom * 100)}%</span>
          </label>
        </>
      )}
      <ErrorText error={error} />
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={!image || locked} onClick={save}>
          {kind === "icon"
            ? locked
              ? "Cropping…"
              : "Apply crop"
            : locked
              ? "Uploading…"
              : "Save avatar"}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          disabled={!image || locked}
          onClick={() => setCrop(initial)}
        >
          Reset
        </Button>
        <Button size="sm" variant="ghost" disabled={locked} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
