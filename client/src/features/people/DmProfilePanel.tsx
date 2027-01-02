import { Phone } from "lucide-react";

import { useBannerUrl, useLoadProfile } from "@/api/profile";
import { Avatar } from "@/components/Avatar";
import { StatusDot } from "@/components/StatusDot";
import { useActivityOf } from "@/features/profile/helpers";
import { bannerStyle } from "@/features/profile/helpers";
import { ProfileActions, ProfileLinks } from "@/features/profile/ProfileCard";
import { readableNameColor } from "@/lib/color";
import { useCalls } from "@/stores/calls";
import { useConnection } from "@/stores/connection";
import { nameOf, statusOf, useProfile } from "@/stores/profiles";
import { useIsBlocked } from "@/stores/safety";
import { useUi } from "@/stores/ui";

export function DmProfilePanel({
  userId,
  conversationId,
}: {
  userId: string;
  conversationId: bigint;
}) {
  const profile = useProfile(userId);
  useLoadProfile(userId);
  const { data: banner } = useBannerUrl(userId, profile?.bannerHash ?? null);
  const activity = useActivityOf(userId);
  const status = statusOf(profile);
  const ws = useConnection((s) => s.ws);
  const inCall = useCalls((s) => s.current !== null);
  const setCallView = useUi((s) => s.setCallView);
  const call = useCalls((s) => s.call);
  const blocked = useIsBlocked(userId);

  return (
    <aside
      aria-label="Profile"
      className="flex w-[280px] shrink-0 flex-col overflow-y-auto border-l border-border bg-surface-1 max-lg:hidden"
    >
      <div
        className="h-20 shrink-0"
        style={bannerStyle(banner ?? null, profile?.accentColor ?? null, "var(--surface-1)")}
      />
      <div className="-mt-10 px-4 pb-6">
        <span className="relative inline-flex rounded-full ring-[5px] ring-surface-1 [&>*:first-child]:size-[76px]! [&>*:first-child]:text-3xl!">
          <Avatar userId={userId} size="lg" />
          <StatusDot
            userId={userId}
            className="absolute right-0.5 bottom-0.5 size-5! border-4 border-surface-1"
          />
        </span>
        <h3
          className="mt-2.5 text-[17px] leading-tight font-semibold tracking-[-0.01em] break-words"
          style={{ color: readableNameColor(profile?.nameColor) }}
        >
          {nameOf(profile)}
        </h3>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {profile?.username && <span>@{profile.username}</span>}
          {profile?.username && profile.pronouns && <span aria-hidden> · </span>}
          {profile?.pronouns && <span>{profile.pronouns}</span>}
        </p>
        {status && (
          <p className="mt-2.5 inline-block max-w-full truncate rounded-md border border-white/[0.06] bg-surface-2 px-2 py-1 text-xs text-foreground/90">
            {status}
          </p>
        )}
        {profile?.bio && (
          <p className="mt-2.5 text-[13px] leading-[1.45] break-words whitespace-pre-wrap text-muted-foreground">
            {profile.bio}
          </p>
        )}
        <ProfileLinks links={profile?.links ?? []} />
        <div className="mt-3 flex gap-1.5">
          {!blocked && (
            <button
              type="button"
              disabled={!ws || inCall}
              onClick={() => {
                if (!ws) return;
                void call(ws, conversationId);
                setCallView("split");
              }}
              className="flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg bg-surface-3 text-xs font-medium hover:bg-surface-4 disabled:opacity-50"
            >
              <Phone className="size-3.5" /> {inCall ? "In a call" : "Call"}
            </button>
          )}
          <ProfileActions userId={userId} message={false} className="contents" />
        </div>

        {activity?.label && (
          <section className="mt-5 rounded-xl border border-border bg-surface-2 p-3">
            <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
              {activity.streaming ? "Streaming" : "Playing"}
            </p>
            <p className="mt-1 truncate text-sm font-semibold">{activity.label}</p>
          </section>
        )}
      </div>
    </aside>
  );
}
