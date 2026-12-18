import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { useEffect } from "react";

import { http } from "@/api/http";
import {
  presenceSettings,
  presenceSettingsKey,
  type PresenceSettingsValue as Settings,
  watchOwnPresence,
} from "@/api/presence-settings";
import { usePresenceSettings } from "@/api/presence-settings-query";
import { ErrorText } from "@/components/form";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { useAuth } from "@/stores/auth";

const OPTIONS = [
  { value: "online", label: "Online", hint: "Friends see you as available.", dot: "bg-success" },
  { value: "idle", label: "Idle", hint: "Shown as away.", dot: "bg-warning" },
  {
    value: "do_not_disturb",
    label: "Do not disturb",
    hint: "Silence notifications and appear busy.",
    dot: "bg-destructive",
  },
  {
    value: "invisible",
    label: "Invisible",
    hint: "You appear offline but can still use Riftnet.",
    dot: "border-2 border-muted-foreground",
  },
] as const;

export function PresenceSettings() {
  const userId = useAuth((s) => s.user?.id);
  const queryClient = useQueryClient();
  const queryKey = presenceSettingsKey(userId);
  const query = usePresenceSettings(userId);
  useEffect(() => watchOwnPresence(queryClient, userId), [queryClient, userId]);

  const update = useMutation({
    mutationFn: async (settings: Settings) =>
      presenceSettings.parse(
        await http<unknown>("/me/settings/presence", { method: "PUT", body: settings }),
      ),
    onSuccess: async (settings) => {
      queryClient.setQueryData(queryKey, settings);
      await queryClient.invalidateQueries({ queryKey });
    },
  });

  const value = query.data?.presence ?? "online";
  const selected = OPTIONS.find((o) => o.value === value);
  return (
    <div>
      <DropdownMenu>
        <DropdownMenuTrigger
          disabled={!query.data || update.isPending}
          className="flex h-9 w-full items-center gap-2 rounded-lg border border-input bg-surface-1 px-3 text-sm disabled:opacity-60"
          aria-label={`Status, ${selected?.label}`}
        >
          <span className={cn("size-2.5 rounded-full", selected?.dot)} />
          {selected?.label}
          <ChevronDown className="ml-auto size-4 text-muted-foreground" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-64">
          <DropdownMenuRadioGroup
            value={value}
            onValueChange={(presence) => {
              const result = presenceSettings.safeParse({ presence });
              if (result.success) update.mutate(result.data);
            }}
          >
            {OPTIONS.map((o) => (
              <DropdownMenuRadioItem key={o.value} value={o.value} className="gap-3 py-2">
                <span className={cn("size-2.5 shrink-0 rounded-full", o.dot)} />
                <span>
                  {o.label}
                  <span className="block text-xs text-muted-foreground">{o.hint}</span>
                </span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <ErrorText error={query.error ?? update.error} />
    </div>
  );
}
