import type { Conversation } from "@/gen/v1/conversations_pb";
import { nameOf, useProfiles } from "@/stores/profiles";
import { useTyping } from "@/stores/typing";

export function TypingIndicator({ conversation }: { conversation: Conversation }) {
  const typing = useTyping((s) => s.typing[conversation.id.toString()]);
  const profiles = useProfiles((s) => s.byId);
  const names = Object.keys(typing ?? {}).map((id) => nameOf(profiles[id]));
  return (
    <p className="flex h-6 items-center px-1 text-xs text-muted-foreground" aria-live="polite">
      {names.length > 0 && (
        <span className="inline-flex min-w-0 items-center gap-1.5">
          <span className="flex gap-0.5">
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className="size-1 animate-bounce rounded-full bg-muted-foreground"
                style={{ animationDelay: `${i * 120}ms` }}
              />
            ))}
          </span>
          <span className="truncate">
            <b className="font-semibold text-foreground/85">
              {names.length > 2 ? `${names.length} people` : names.join(" and ")}
            </b>{" "}
            {names.length === 1 ? "is" : "are"} typing…
          </span>
        </span>
      )}
    </p>
  );
}
