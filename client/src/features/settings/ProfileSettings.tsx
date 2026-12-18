import { zodResolver } from "@hookform/resolvers/zod";
import { ImagePlus, UserRoundPen } from "lucide-react";
import { type Ref, useEffect, useImperativeHandle, useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";

import {
  type ProfileUpdate,
  useRemoveAvatar,
  useRemoveBanner,
  useUpdateProfile,
  useUploadAvatar,
  useUploadBanner,
} from "@/api/profile";
import { Button, ErrorText, Input, Textarea } from "@/components/form";
import { ProfileCardBody } from "@/features/profile/ProfileCard";
import {
  AVATAR_TYPES,
  avatarFileProblem,
  MAX_BIO,
  MAX_PRONOUNS,
  type ProfileForm,
  profileSchema,
} from "@/schemas/profile";
import { useProfile } from "@/stores/profiles";

import { PresenceSettings } from "./PresenceSettings";

const DEFAULT_ACCENT = "#8b45ff";

function useImagePick(label: string) {
  const input = useRef<HTMLInputElement>(null);
  const [removed, setRemoved] = useState(false);
  const [preview, setPreview] = useState<{ file: File; url: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview.url);
    },
    [preview],
  );

  const fileInput = (
    <input
      aria-label={label}
      ref={input}
      type="file"
      accept={AVATAR_TYPES.join(",")}
      className="hidden"
      onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file) return;
        const problem = avatarFileProblem(file);
        setError(problem);
        if (!problem) {
          setRemoved(false);
          setPreview({ file, url: URL.createObjectURL(file) });
        }
      }}
    />
  );
  return {
    preview,
    error,
    fileInput,
    browse: () => input.current?.click(),
    removed,
    changed: !!preview || removed,
    remove: () => {
      setError(null);
      setPreview(null);
      setRemoved(true);
    },
    clear: () => {
      setError(null);
      setPreview(null);
      setRemoved(false);
    },
  };
}

function orNull(s: string | undefined): string | null {
  const t = s?.trim();
  return t === undefined || t === "" ? null : t;
}

function ImageActions({
  kind,
  pick,
  exists,
}: {
  kind: "avatar" | "banner";
  pick: ReturnType<typeof useImagePick>;
  exists: boolean;
}) {
  const Icon = kind === "avatar" ? UserRoundPen : ImagePlus;
  return (
    <div className="min-w-0">
      {pick.fileInput}
      <Button variant="secondary" size="sm" block onClick={pick.browse}>
        <Icon />
        Change {kind}
      </Button>
      {pick.changed ? (
        <Button variant="ghost" size="sm" block className="px-1 text-xs" onClick={pick.clear}>
          Undo {kind} {pick.removed ? "removal" : "change"}
        </Button>
      ) : (
        exists && (
          <Button
            variant="ghost"
            size="sm"
            block
            className="text-muted-foreground hover:text-destructive"
            onClick={pick.remove}
          >
            Remove {kind}
          </Button>
        )
      )}
      <ErrorText error={pick.error} />
    </div>
  );
}

export interface ProfileEditor {
  editState: () => "clean" | "dirty" | "saving";
}

export function ProfileSettings({ myId, ref }: { myId: string; ref: Ref<ProfileEditor> }) {
  const me = useProfile(myId);
  const update = useUpdateProfile();
  const uploadAvatar = useUploadAvatar();
  const removeAvatar = useRemoveAvatar();
  const uploadBanner = useUploadBanner();
  const removeBanner = useRemoveBanner();
  const avatar = useImagePick("Avatar image");
  const banner = useImagePick("Banner image");
  const [saved, setSaved] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const form = useForm<ProfileForm>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      display_name: me?.displayName ?? "",
      bio: me?.bio ?? "",
      custom_status: me?.customStatus ?? "",
      pronouns: me?.pronouns ?? "",
      accent_color: me?.accentColor ?? "",
    },
  });
  const draft = useWatch({ control: form.control });
  const accent = draft.accent_color?.trim().toLowerCase() ?? "";
  const accentValid = /^#[0-9a-f]{6}$/.test(accent);

  const { dirtyFields, isDirty, isSubmitting } = form.formState;
  const saving =
    isSubmitting ||
    update.isPending ||
    uploadAvatar.isPending ||
    removeAvatar.isPending ||
    uploadBanner.isPending ||
    removeBanner.isPending;
  const dirty = isDirty || avatar.changed || banner.changed;
  useImperativeHandle(ref, () => ({
    editState() {
      if (saving) return "saving";
      const defaults = form.formState.defaultValues;
      const edited = Object.entries(form.getValues()).some(
        ([key, value]) => defaults?.[key as keyof ProfileForm] !== value,
      );
      return edited || avatar.changed || banner.changed ? "dirty" : "clean";
    },
  }));

  function discard() {
    form.reset();
    avatar.clear();
    banner.clear();
    setFailure(null);
    setSaved(false);
  }

  const onSave = form.handleSubmit(async (values) => {
    setFailure(null);
    const changed = Object.fromEntries(
      Object.entries(values).filter(([k]) => dirtyFields[k as keyof ProfileForm]),
    ) as ProfileUpdate;
    let part = "profile";
    try {
      if (Object.keys(changed).length) {
        await update.mutateAsync(changed);
        form.reset(values);
      }
      part = "avatar";
      if (avatar.preview) await uploadAvatar.mutateAsync(avatar.preview.file);
      else if (avatar.removed) await removeAvatar.mutateAsync();
      avatar.clear();
      part = "banner";
      if (banner.preview) await uploadBanner.mutateAsync(banner.preview.file);
      else if (banner.removed) await removeBanner.mutateAsync();
      banner.clear();
      setSaved(true);
    } catch (error) {
      setFailure(
        `Couldn’t save your ${part}. ${error instanceof Error ? error.message : "Try again."}`,
      );
    }
  });

  const previewProfile = me && {
    ...me,
    avatarHash: avatar.removed ? null : me.avatarHash,
    bannerHash: banner.removed ? null : me.bannerHash,
    displayName: orNull(draft.display_name),
    bio: orNull(draft.bio),
    customStatus: orNull(draft.custom_status),
    pronouns: orNull(draft.pronouns),
    accentColor: accentValid ? accent : null,
  };

  return (
    <form onSubmit={onSave}>
      <div className="grid gap-7 lg:grid-cols-[minmax(0,1fr)_300px]">
        <fieldset disabled={saving} className="min-w-0 space-y-5">
          <section className="space-y-2">
            <h3 className="text-[15px] font-semibold">Status</h3>
            <PresenceSettings />
            <p className="text-xs text-muted-foreground">Your availability updates immediately.</p>
          </section>
          <section className="space-y-4 border-t border-border pt-5">
            <h3 className="text-[15px] font-semibold">About you</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="Display name"
                placeholder={me?.username ? `@${me.username}` : "Display name"}
                {...form.register("display_name")}
                error={form.formState.errors.display_name?.message}
              />
              <Input
                label="Pronouns"
                placeholder="e.g. they/them"
                maxLength={MAX_PRONOUNS}
                {...form.register("pronouns")}
                error={form.formState.errors.pronouns?.message}
              />
            </div>
            <Input
              label="Custom status"
              placeholder="What are you up to?"
              {...form.register("custom_status")}
              error={form.formState.errors.custom_status?.message}
            />
            <Textarea
              label="Bio"
              rows={3}
              maxLength={MAX_BIO}
              placeholder="Tell people a little about yourself"
              {...form.register("bio")}
              error={form.formState.errors.bio?.message}
              hint={`${draft.bio?.length ?? 0}/${MAX_BIO}`}
            />
          </section>
        </fieldset>
        <fieldset
          disabled={saving}
          className="w-full min-w-0 max-w-sm justify-self-center space-y-4 self-start lg:sticky lg:top-0"
        >
          {previewProfile && (
            <aside aria-label="Profile preview" className="w-full">
              <p className="mb-3 text-[15px] font-semibold">Live preview</p>
              <ProfileCardBody
                profile={previewProfile}
                avatarPreview={avatar.preview?.url}
                bannerPreview={banner.preview?.url}
              />
            </aside>
          )}
          <section className="space-y-3">
            <h3 className="sr-only">Appearance</h3>
            <div className="grid gap-2 min-[380px]:grid-cols-2">
              <ImageActions kind="avatar" pick={avatar} exists={!!me?.avatarHash} />
              <ImageActions kind="banner" pick={banner} exists={!!me?.bannerHash} />
            </div>
            <p className="text-xs text-muted-foreground">PNG, JPEG, WebP or GIF up to 8 MB each.</p>
            <div className="flex items-end gap-2">
              <input
                type="color"
                aria-label="Pick accent color"
                value={accentValid ? accent : DEFAULT_ACCENT}
                onChange={(e) =>
                  form.setValue("accent_color", e.target.value, {
                    shouldDirty: true,
                    shouldValidate: true,
                  })
                }
                className="mb-0.5 size-10 shrink-0 cursor-pointer rounded-lg border border-border bg-transparent"
              />
              <div className="flex-1">
                <Input
                  label="Accent color"
                  placeholder="#rrggbb"
                  {...form.register("accent_color")}
                  error={form.formState.errors.accent_color?.message}
                />
              </div>
              {draft.accent_color && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="mb-1"
                  onClick={() =>
                    form.setValue("accent_color", "", { shouldDirty: true, shouldValidate: true })
                  }
                >
                  Clear
                </Button>
              )}
            </div>
          </section>
        </fieldset>
      </div>
      {dirty || saving ? (
        <div className="sticky bottom-2 z-10 mt-5 flex flex-wrap items-center justify-end gap-2 rounded-xl border border-border bg-popover p-3 shadow-xl shadow-black/40">
          <div className="mr-auto text-sm max-sm:w-full">
            {failure ? (
              <ErrorText error={failure} />
            ) : (
              <span role="status">{saving ? "Saving…" : "Unsaved changes"}</span>
            )}
          </div>
          <Button variant="ghost" disabled={saving} onClick={discard}>
            Discard
          </Button>
          <Button type="submit" disabled={saving}>
            Save profile
          </Button>
        </div>
      ) : (
        saved && (
          <p role="status" className="mt-4 text-sm text-success">
            Profile saved
          </p>
        )
      )}
    </form>
  );
}
