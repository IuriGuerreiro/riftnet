import { ImagePlus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";

import { changeServerImage, type ServerImage, useServerImage } from "@/api/server-images";
import { useServerMutation } from "@/api/server-roles";
import type { ServerSummary } from "@/api/servers";
import { Button, ErrorText } from "@/components/form";
import { ServerIcon } from "@/components/ServerIcon";
import { AvatarCropper } from "@/features/settings/AvatarCropper";
import { useImagePick } from "@/features/settings/useImagePick";

function useImageDraft(server: ServerSummary, kind: ServerImage) {
  const pick = useImagePick(`Choose server ${kind} image`);
  const hash = kind === "icon" ? server.icon_hash : server.banner_hash;
  const [crop, setCrop] = useState<{ file: Blob; url: string }>();
  useEffect(
    () => () => {
      if (crop) URL.revokeObjectURL(crop.url);
    },
    [crop],
  );
  const [removed, setRemoved] = useState(false);
  const change = useServerMutation(server.id, (file: Blob | null) =>
    changeServerImage(server.id, kind, file),
  );
  const image = kind === "icon" ? crop : pick.preview;
  const dirty = !!image || removed;
  function reset() {
    pick.clear();
    setCrop(undefined);
    setRemoved(false);
    change.reset();
  }
  return {
    pick,
    hash: removed ? null : hash,
    image,
    dirty,
    pending: change.isPending,
    error: pick.error ?? change.error,
    reset,
    apply: (file: Blob) => {
      setCrop({ file, url: URL.createObjectURL(file) });
      pick.clear();
      setRemoved(false);
    },
    save() {
      if (dirty) change.mutate(image?.file ?? null, { onSuccess: reset });
    },
    controls(disabled: boolean) {
      const exists = image ?? (hash && !removed);
      return (
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            disabled={disabled}
            onClick={() => {
              change.reset();
              pick.browse();
            }}
          >
            <ImagePlus />
            {exists ? "Change" : "Add"} {kind}
          </Button>
          {exists && (
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={`Remove ${kind}`}
              title={`Remove ${kind}`}
              disabled={disabled}
              onClick={() => {
                reset();
                setRemoved(!!hash);
              }}
              className="text-muted-foreground hover:text-destructive"
            >
              <Trash2 />
            </Button>
          )}
        </div>
      );
    },
  };
}

export function ServerImages({ server }: { server: ServerSummary }) {
  const icon = useImageDraft(server, "icon");
  const banner = useImageDraft(server, "banner");
  const saved = useServerImage(server.id, "banner", banner.hash);
  const pending = icon.pending || banner.pending;
  const dirty = icon.dirty || banner.dirty;
  const cropping = icon.pick.preview;
  return (
    <section aria-label="Server appearance" className="flex flex-1 min-w-0 flex-col gap-8">
      {icon.pick.fileInput}
      {banner.pick.fileInput}
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="space-y-6">
          <div className="space-y-3">
            <h2 className="font-display font-semibold">Server icon</h2>
            <p className="text-sm text-muted-foreground">
              Shown in the server list. Choose a square crop.
            </p>
            {cropping ? (
              <AvatarCropper
                kind="icon"
                src={cropping.url}
                busy={pending}
                onSave={icon.apply}
                onCancel={icon.pick.clear}
              />
            ) : (
              icon.controls(pending)
            )}
            <ErrorText error={icon.error} />
          </div>
          <div className="space-y-3 border-t border-border pt-6">
            <h2 className="font-display font-semibold">Server banner</h2>
            <p className="text-sm text-muted-foreground">
              Optional cover above the channels. Images are cropped to 5:2.
            </p>
            {banner.controls(pending)}
            <ErrorText error={banner.error} />
          </div>
          <p className="text-xs text-muted-foreground">PNG, JPEG, WebP or GIF · Up to 8 MB each</p>
        </div>
        <aside className="min-w-0 space-y-3 lg:sticky lg:top-0">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Live preview
          </h2>
          <div className="overflow-hidden rounded-xl border border-border bg-surface-1">
            {(banner.image ?? saved.src) && (
              <img
                {...(banner.image ? { src: banner.image.url } : saved)}
                className="aspect-[5/2] w-full object-cover"
                alt="Server banner preview"
              />
            )}
            <div className="flex items-center gap-3 p-4">
              {icon.image ? (
                <img
                  src={icon.image.url}
                  className="size-14 shrink-0 rounded-[28%] object-cover"
                  alt="Server icon preview"
                />
              ) : (
                <ServerIcon name={server.name} id={server.id} hash={icon.hash} size={56} active />
              )}
              <span className="truncate font-display font-semibold">{server.name}</span>
            </div>
          </div>
        </aside>
      </div>
      <footer className="sticky -bottom-6 mt-auto flex flex-wrap items-center justify-end gap-3 border-t border-border bg-background py-4">
        {dirty && (
          <Button
            variant="ghost"
            disabled={pending}
            onClick={() => {
              icon.reset();
              banner.reset();
            }}
          >
            Discard changes
          </Button>
        )}
        <Button
          disabled={!dirty || pending || !!cropping}
          onClick={() => {
            icon.save();
            banner.save();
          }}
        >
          {pending ? "Saving…" : "Save changes"}
        </Button>
      </footer>
    </section>
  );
}
