import { ChevronRight, Crown } from "lucide-react";
import { type ReactNode, useState } from "react";

import { AvatarWithStatus } from "@/components/AvatarWithStatus";
import { ActivityLine } from "@/features/profile/ActivityLine";
import { ProfileTrigger } from "@/features/profile/ProfileTrigger";
import { readableNameColor } from "@/lib/color";
import { cn } from "@/lib/utils";
import { PresenceStatus, usePresence } from "@/stores/presence";
import { statusOf, useProfile } from "@/stores/profiles";

export interface Person {
  id: string;
  name: string;
  owner?: boolean;
  color?: string;
  nameColor?: string;
  nickname?: string;
  role?: { name: string; position: number };
}

function Label({ children }: { children: ReactNode }) {
  return (
    <p className="px-2 pt-4 pb-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
      {children}
    </p>
  );
}

function Row({ p, online, extra }: { p: Person; online: boolean; extra?: ReactNode }) {
  const profile = useProfile(p.id);
  const status = statusOf(profile);
  const nameColor = profile ? profile.nameColor : p.nameColor;
  return (
    <div className="group/person flex items-center gap-1 rounded-lg pr-1 hover:bg-accent/60">
      <ProfileTrigger
        userId={p.id}
        label={p.name}
        nickname={p.nickname}
        className={cn(
          "flex min-w-0 flex-1 items-center gap-2.5 px-2 py-1.5 text-left",
          !online && "opacity-70",
        )}
      >
        <AvatarWithStatus userId={p.id} ringClass="border-surface-1" />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1">
            <span
              className="truncate text-[13px] font-medium"
              style={{ color: p.color ?? readableNameColor(nameColor) }}
            >
              {p.name}
            </span>
            {p.owner && <Crown aria-label="Owner" className="size-3 shrink-0 text-warning/80" />}
          </span>
          {status && <span className="block truncate text-xs text-muted-foreground">{status}</span>}
          <ActivityLine userId={p.id} />
        </span>
      </ProfileTrigger>
      {extra}
    </div>
  );
}

export function PeoplePanel({
  people,
  footer,
  rowExtra,
}: {
  people: Person[];
  footer?: ReactNode;
  rowExtra?: (p: Person) => ReactNode;
}) {
  const statuses = usePresence((s) => s.statuses);
  const [q, setQ] = useState("");
  const [showOffline, setShowOffline] = useState(false);
  const [byRole, setByRole] = useState(true);
  const grouped = byRole && people.some((p) => p.role);
  const query = q.trim().toLowerCase();
  const shown = people
    .filter((p) => p.name.toLowerCase().includes(query))
    .sort((a, b) => a.name.localeCompare(b.name));
  const isOnline = (p: Person) =>
    (statuses[p.id] ?? PresenceStatus.OFFLINE) !== PresenceStatus.OFFLINE;
  const online = shown.filter(isOnline);
  const offline = shown.filter((p) => !isOnline(p));
  const groups = new Map<number, Person[]>();
  for (const person of shown) {
    const rank = person.role?.position ?? 0;
    const list = groups.get(rank) ?? [];
    list.push(person);
    groups.set(rank, list);
  }
  const offlineExpanded = Boolean(query) || showOffline;

  return (
    <aside
      aria-label="Members"
      className="w-[260px] shrink-0 overflow-y-auto border-l border-border bg-surface-1 px-2 pb-4 max-lg:hidden"
    >
      <div className="sticky top-0 z-10 -mx-2 bg-surface-1 px-2 pt-2.5 pb-1">
        {people.some((p) => p.role) && (
          <div className="flex items-center justify-between px-1 pb-2 text-xs">
            <strong>Members</strong>
            <button
              type="button"
              className="rounded-md bg-surface-3 px-2 py-1 text-brand-text"
              onClick={() => setByRole(!byRole)}
            >
              {byRole ? "Group by status" : "Group by role"}
            </button>
          </div>
        )}
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="Search members"
          placeholder="Search members"
          className="h-8 w-full rounded-lg border border-white/[0.06] bg-background px-2.5 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-brand"
        />
      </div>
      {query && shown.length === 0 ? (
        <p className="px-2 py-8 text-center text-xs text-muted-foreground">No one matches that.</p>
      ) : grouped ? (
        [...groups.entries()]
          .sort(([a], [b]) => b - a)
          .map(([rank, list]) => (
            <section key={rank}>
              <Label>
                {list[0]?.role?.name} · {list.length}
              </Label>
              {list.map((person) => (
                <Row
                  key={person.id}
                  p={person}
                  online={isOnline(person)}
                  extra={rowExtra?.(person)}
                />
              ))}
            </section>
          ))
      ) : (
        <Label>Online · {online.length}</Label>
      )}
      {!grouped && online.map((p) => <Row key={p.id} p={p} online extra={rowExtra?.(p)} />)}
      {!grouped && offline.length > 0 && (
        <>
          <button
            type="button"
            aria-expanded={offlineExpanded}
            onClick={() => setShowOffline((v) => !v)}
            className="flex w-full items-center gap-1 px-2 pt-4 pb-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase hover:text-foreground"
          >
            <ChevronRight
              className={cn("size-3 transition-transform", offlineExpanded && "rotate-90")}
            />
            Offline · {offline.length}
          </button>
          {offlineExpanded &&
            offline.map((p) => <Row key={p.id} p={p} online={false} extra={rowExtra?.(p)} />)}
        </>
      )}
      {footer}
    </aside>
  );
}
