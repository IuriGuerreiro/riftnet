import { ImagePlus, Trash2 } from "lucide-react";
import { useState } from "react";

import { changeServerImage, type ServerImage, useServerImage } from "@/api/server-images";
import { useServerMutation } from "@/api/server-roles";
import type { ServerSummary } from "@/api/servers";
import { Button, ConfirmDialog, ErrorText } from "@/components/form";
import { ServerIcon } from "@/components/ServerIcon";
import { AvatarCropper } from "@/features/settings/AvatarCropper";
import { useImagePick } from "@/features/settings/useImagePick";

export function ServerImages({ server, name }: { server: ServerSummary; name: string }) {
  const icon = useImagePick();
  const banner = useImagePick();
  const saved = useServerImage(server.id, "banner", server.banner_hash);
  const [removing, setRemoving] = useState<ServerImage>();
  const change = useServerMutation(
    server.id,
    ({ kind, file }: { kind: ServerImage; file: Blob | null }) =>
      changeServerImage(server.id, kind, file),
  );
  const pending = change.isPending;
  function controls(kind: ServerImage) {
    const pick = kind === "icon" ? icon : banner;
    const exists = kind === "icon" ? server.icon_hash : server.banner_hash;
    return (
      <div className="flex items-center gap-1">
        <Button
          size="sm"
          variant="secondary"
          disabled={pending}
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
            disabled={pending}
            onClick={() => {
              change.reset();
              setRemoving(kind);
            }}
            className="text-muted-foreground hover:text-destructive"
          >
            <Trash2 />
          </Button>
        )}
      </div>
    );
  }
  return (
    <section aria-label="Server appearance" className="min-w-0 space-y-4">
      {icon.fileInput}
      {banner.fileInput}
      {icon.preview ? (
        <AvatarCropper
          kind="icon"
          src={icon.preview.url}
          busy={pending}
          onSave={(file) => change.mutate({ kind: "icon", file }, { onSuccess: icon.clear })}
          onCancel={() => {
            icon.clear();
            change.reset();
          }}
        />
      ) : (
        <>
          <div className="overflow-hidden rounded-xl border border-border bg-surface-1">
            {(banner.preview ?? saved.src) && (
              <img
                {...(banner.preview ? { src: banner.preview.url } : saved)}
                className="aspect-[5/2] w-full object-cover"
                alt="Server banner preview"
              />
            )}
            <div className="flex items-center gap-3 p-4">
              <ServerIcon name={name} id={server.id} hash={server.icon_hash} size={52} active />
              <span className="truncate font-display font-semibold">{name}</span>
            </div>
          </div>
          {banner.preview ? (
            <div className="flex gap-2">
              <Button
                size="sm"
                disabled={pending}
                onClick={() =>
                  banner.preview &&
                  change.mutate(
                    { kind: "banner", file: banner.preview.file },
                    { onSuccess: banner.clear },
                  )
                }
              >
                {pending ? "Uploading…" : "Save banner"}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={pending}
                onClick={() => {
                  banner.clear();
                  change.reset();
                }}
              >
                Cancel
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {controls("icon")}
              {controls("banner")}
            </div>
          )}
          <p className="text-xs leading-relaxed text-muted-foreground">
            PNG, JPEG, WebP or GIF up to 8 MB. Icons are square. Banners are cropped to 5:2.
          </p>
        </>
      )}
      <ErrorText error={icon.error ?? banner.error ?? (!removing && change.error)} />
      {removing && (
        <ConfirmDialog
          title={`Remove server ${removing}?`}
          confirmLabel={`Remove ${removing}`}
          mutation={change}
          onClose={() => {
            setRemoving(undefined);
            change.reset();
          }}
          onConfirm={() =>
            change.mutate(
              { kind: removing, file: null },
              { onSuccess: () => setRemoving(undefined) },
            )
          }
        >
          {removing === "icon"
            ? "The server will show its initials again."
            : "The image above the channel list will disappear for everyone."}
        </ConfirmDialog>
      )}
    </section>
  );
}
