import {
  Ban,
  ExternalLink,
  Flag,
  MessageSquare,
  MoreHorizontal,
  ShieldCheck,
  UserMinus,
  UserPlus,
} from "lucide-react";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";

import { useBannerUrl, useLoadProfile } from "@/api/profile";
import type { Friend } from "@/api/types";
import { Avatar } from "@/components/Avatar";
import { StatusDot } from "@/components/StatusDot";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useOpenPlace } from "@/features/shell/useOpen";
import { readableNameColor } from "@/lib/color";
import { linkLabel } from "@/schemas/profile";
import { useConnection } from "@/stores/connection";
import { useFriends } from "@/stores/friends";
import { useProfileCard } from "@/stores/profileCard";
import { nameOf, type Profile, statusOf, useProfile } from "@/stores/profiles";
import { useIsBlocked, useSafety } from "@/stores/safety";

import { ActivityLine } from "./ActivityLine";
import { bannerStyle } from "./helpers";
import { placeCard } from "./position";
import { TRIGGER_ATTR } from "./ProfileTrigger";

const CARD_WIDTH = 300;

export function ProfileCardHost() {
  const shown = useProfileCard((s) => s.shown);
  const close = useProfileCard((s) => s.close);
  if (!shown) return null;
  return <FloatingCard key={shown.userId} {...shown} onClose={close} />;
}

function FloatingCard({
  userId,
  anchor,
  nickname,
  onClose,
}: {
  userId: string;
  anchor: { top: number; left: number; right: number; bottom: number };
  nickname?: string;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const profile = useProfile(userId);
  const load = useLoadProfile(userId);
  const width = Math.min(CARD_WIDTH, window.innerWidth - 16);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const place = () =>
      setPos(placeCard(anchor, width, el.offsetHeight, window.innerWidth, window.innerHeight));
    place();
    const ro = new ResizeObserver(place);
    ro.observe(el);
    return () => ro.disconnect();
  }, [anchor, width]);

  const visible = pos !== null;
  useEffect(() => {
    if (visible) ref.current?.focus();
  }, [visible]);

  useLayoutEffect(() => {
    const card = ref.current;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Element;
      if (
        ref.current?.contains(t) ||
        t.closest(`[${TRIGGER_ATTR}], [data-radix-popper-content-wrapper], [role="dialog"]`)
      )
        return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector('[role="menu"], [role="alertdialog"]'))
        onClose();
    };
    const onScroll = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const listeners = new AbortController();
    const { signal } = listeners;
    document.addEventListener("mousedown", onDown, { signal });
    document.addEventListener("keydown", onKey, { signal });
    document.addEventListener("scroll", onScroll, { capture: true, signal });
    window.addEventListener("resize", onClose, { signal });
    return () => {
      listeners.abort();
      if (opener?.isConnected && card?.contains(document.activeElement)) opener.focus();
    };
  }, [onClose]);

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={`Profile of ${nameOf(profile)}`}
      tabIndex={-1}
      style={{ width, top: pos?.top ?? anchor.top, left: pos?.left ?? anchor.right }}
      className={`fixed z-50 max-h-[calc(100vh-16px)] overflow-y-auto rounded-xl outline-none ${
        visible ? "" : "invisible"
      }`}
    >
      {profile ? (
        <ProfileCardBody
          profile={profile}
          nickname={nickname}
          actions={<ProfileActions userId={userId} onDone={onClose} />}
        />
      ) : (
        <div className="space-y-3 rounded-xl border border-border bg-popover p-4 shadow-2xl">
          {load.isError ? (
            <p className="text-sm text-muted-foreground">Couldn't load this profile.</p>
          ) : (
            <>
              <div className="h-20 animate-pulse rounded-lg bg-surface-2" />
              <div className="h-4 w-1/2 animate-pulse rounded bg-surface-2" />
            </>
          )}
        </div>
      )}
    </div>
  );
}

export function ProfileCardBody({
  profile,
  nickname,
  avatarPreview,
  bannerPreview,
  actions,
}: {
  profile: Profile;
  nickname?: string;
  avatarPreview?: string;
  bannerPreview?: string | null;
  actions?: ReactNode;
}) {
  const { data: bannerUrl } = useBannerUrl(profile.id, profile.bannerHash);
  const banner = bannerPreview ?? bannerUrl ?? null;
  const status = statusOf(profile);

  return (
    <article className="overflow-hidden rounded-xl border border-border bg-popover shadow-2xl shadow-black/40">
      <div className="h-20" style={bannerStyle(banner, profile.accentColor)} />
      <div className="-mt-8 p-4 pt-0">
        <span className="relative inline-flex rounded-full ring-4 ring-popover [&>*:first-child]:size-16! [&>*:first-child]:text-2xl!">
          {avatarPreview ? (
            <img src={avatarPreview} alt="Avatar preview" className="rounded-full object-cover" />
          ) : (
            <Avatar userId={profile.id} size="lg" preview={profile} />
          )}
          <StatusDot
            userId={profile.id}
            className="absolute right-0 bottom-0 size-4.5! border-[3px] border-popover"
          />
        </span>
        <h3
          className="mt-1.5 text-base leading-tight font-semibold break-words"
          style={{ color: readableNameColor(profile.nameColor) }}
        >
          {nickname ?? nameOf(profile)}
        </h3>
        {nickname && profile.displayName && nickname !== profile.displayName && (
          <p className="text-[13px] break-words">{profile.displayName}</p>
        )}
        <p className="text-xs text-muted-foreground">
          {profile.username && <span>@{profile.username}</span>}
          {profile.username && profile.pronouns && <span aria-hidden> · </span>}
          {profile.pronouns && <span>{profile.pronouns}</span>}
        </p>
        {status && (
          <p className="mt-2.5 inline-block max-w-full truncate rounded-md border border-white/[0.06] bg-surface-2 px-2 py-1 text-xs text-foreground/90">
            {status}
          </p>
        )}
        {profile.bio && (
          <p className="mt-2.5 text-[13px] leading-[1.45] break-words whitespace-pre-wrap text-muted-foreground">
            {profile.bio}
          </p>
        )}
        <ProfileLinks links={profile.links} />
        <ActivityLine userId={profile.id} className="mt-2" />
        {actions}
      </div>
    </article>
  );
}

export function ProfileLinks({ links }: { links: string[] }) {
  if (!links.length) return null;
  return (
    <ul aria-label="Links" className="mt-2.5 flex flex-wrap gap-1.5">
      {links.map((link) => (
        <li key={link} className="max-w-full">
          <a
            href={link}
            target="_blank"
            rel="noopener noreferrer nofollow"
            title={link}
            className="flex items-center gap-1 rounded-md bg-surface-2 px-2 py-1 text-xs text-muted-foreground hover:bg-surface-3 hover:text-foreground"
          >
            <ExternalLink className="size-3 shrink-0" aria-hidden />
            <span className="truncate">{linkLabel(link)}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

export function ProfileActions({
  userId,
  onDone,
  message = true,
  className = "mt-3 flex gap-1.5",
}: {
  userId: string;
  onDone?: () => void;
  message?: boolean;
  className?: string;
}) {
  const me = useConnection((s) => s.user);
  const list = useFriends((s) => s.list);
  const { sendRequest, accept, deleteRequest, removeFriend } = useFriends();
  const profile = useProfile(userId);
  const go = useOpenPlace();
  const [confirm, setConfirm] = useState<"remove" | "block" | null>(null);
  const blocked = useIsBlocked(userId);
  const { block, unblock } = useSafety();
  const openReport = useSafety((s) => s.openReport);
  if (me?.id.toString() === userId) return null;
  const has = (l: Friend[]) => l.some((f) => f.user.id === userId);
  const state = has(list.friends)
    ? "friend"
    : has(list.outgoing)
      ? "outgoing"
      : has(list.incoming)
        ? "incoming"
        : "none";
  const username = profile?.username;

  return (
    <div className={className}>
      {blocked && (
        <Button
          size="sm"
          variant="secondary"
          className="flex-1"
          onClick={() => void unblock(userId)}
        >
          <ShieldCheck /> Unblock
        </Button>
      )}
      {message && !blocked && (
        <Button
          variant="default"
          size="sm"
          className="flex-1"
          disabled={!username}
          onClick={() => {
            if (username) go.dm(username);
            onDone?.();
          }}
        >
          <MessageSquare /> Message
        </Button>
      )}
      {state !== "friend" && !blocked && (
        <Button
          size="sm"
          variant="secondary"
          className={message ? undefined : "flex-1"}
          disabled={!username && state === "none"}
          onClick={() =>
            state === "outgoing"
              ? void deleteRequest(userId)
              : state === "incoming"
                ? void accept(userId)
                : username && void sendRequest(username)
          }
        >
          <UserPlus />
          {state === "outgoing" ? "Cancel request" : state === "incoming" ? "Accept" : "Add friend"}
        </Button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="icon-sm" variant="secondary" aria-label="More">
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          {state === "friend" && (
            <>
              <DropdownMenuItem variant="destructive" onSelect={() => setConfirm("remove")}>
                <UserMinus /> Remove friend
              </DropdownMenuItem>
              <DropdownMenuSeparator />
            </>
          )}
          {!blocked && (
            <DropdownMenuItem variant="destructive" onSelect={() => setConfirm("block")}>
              <Ban /> Block
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            variant="destructive"
            onSelect={() => {
              openReport({ userId });
              onDone?.();
            }}
          >
            <Flag /> Report
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={confirm !== null} onOpenChange={(open) => !open && setConfirm(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>
              {confirm === "block" ? "Block" : "Remove"} {nameOf(profile)}?
            </DialogTitle>
            <DialogDescription>
              {confirm === "block"
                ? "You won't be able to DM each other or send friend requests, and you'll stop being friends. Their messages in group chats will be hidden. They won't be told."
                : "They won't be told. You can send a new request later."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirm(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                void (confirm === "block" ? block(userId) : removeFriend(userId));
                setConfirm(null);
              }}
            >
              {confirm === "block" ? "Block" : "Remove friend"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
