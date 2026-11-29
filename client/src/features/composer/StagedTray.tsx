import { FileText, Film, X } from "lucide-react";

import { formatBytes } from "@/features/media/format";

function objectUrl(file: File) {
  return (el: HTMLImageElement | HTMLVideoElement | null) => {
    if (!el) return;
    const url = URL.createObjectURL(file);
    el.src = url;
    return () => URL.revokeObjectURL(url);
  };
}

function Preview({ file }: { file: File }) {
  if (file.type.startsWith("image/"))
    return <img ref={objectUrl(file)} alt={file.name} className="size-full object-cover" />;
  if (file.type.startsWith("video/"))
    return (
      <>
        <video ref={objectUrl(file)} muted preload="metadata" className="size-full object-cover" />
        <span className="absolute bottom-1 left-1 grid size-5 place-items-center rounded bg-black/60 text-white">
          <Film className="size-3" />
        </span>
      </>
    );
  return <FileText className="size-8 text-brand-text" />;
}

export function StagedTray({
  files,
  busy,
  progress,
  error,
  onRemove,
}: {
  files: File[];
  busy: boolean;
  progress: string | null;
  error: string | null;
  onRemove: (index: number) => void;
}) {
  if (files.length === 0 && !error) return null;
  return (
    <div className="border-b border-border p-2.5 pb-3">
      {files.length > 0 && (
        <div className="flex gap-2 overflow-x-auto pt-1.5">
          {files.map((file, i) => (
            <div
              key={`${file.name}:${file.size}:${file.lastModified}`}
              className="animate-in fade-in zoom-in-95 relative w-28 shrink-0 duration-150"
            >
              <div className="relative grid h-24 place-items-center overflow-hidden rounded-lg border border-border bg-surface-3">
                <Preview file={file} />
              </div>
              <p className="mt-1 truncate text-[11px] text-foreground/80">{file.name}</p>
              <p className="text-[10px] text-muted-foreground">{formatBytes(file.size)}</p>
              {!busy && (
                <button
                  type="button"
                  aria-label={`Remove ${file.name}`}
                  onClick={() => onRemove(i)}
                  className="absolute -top-1.5 -right-1.5 grid size-6 place-items-center rounded-full border border-border bg-popover text-muted-foreground shadow transition-colors hover:bg-danger-fill hover:text-white"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      {progress && (
        <p role="status" className="mt-1.5 text-xs text-muted-foreground">
          {progress}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-1.5 text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
