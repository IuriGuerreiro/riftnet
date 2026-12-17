import { CircleAlert } from "lucide-react";

export function AuthError({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <div
      data-slot="alert"
      role="alert"
      className="relative grid w-full grid-cols-[0_1fr] items-start gap-y-0.5 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive animate-in fade-in has-[>svg]:grid-cols-[calc(var(--spacing)*4)_1fr] has-[>svg]:gap-x-3 [&>svg]:size-4 [&>svg]:translate-y-0.5 [&>svg]:text-current"
    >
      <CircleAlert />
      <div
        data-slot="alert-description"
        className="col-start-2 grid justify-items-start gap-1 text-sm text-destructive/90"
      >
        {error instanceof Error ? error.message : "Something went wrong."}
      </div>
    </div>
  );
}
