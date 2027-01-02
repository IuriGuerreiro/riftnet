import { useNavigate, useSearch } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { useState } from "react";

import { type OAuthProvider, PROVIDER_LABEL, startOAuth, useOAuthProviders } from "@/api/oauth";
import { GoogleIcon } from "@/components/auth/GoogleIcon";
import { ErrorText } from "@/components/form";
import { Button } from "@/components/ui/button";
import { readWorkspaceSearch } from "@/schemas/workspace";

export function OAuthButtons() {
  const providers = useOAuthProviders();
  const navigate = useNavigate();
  const { invite } = useSearch({ from: "__root__", select: readWorkspaceSearch });
  const [pending, setPending] = useState<OAuthProvider | null>(null);
  const [error, setError] = useState<unknown>(null);
  const list = providers.data?.providers ?? [];
  if (list.length === 0) return null;

  const go = (p: OAuthProvider) => {
    setPending(p);
    setError(null);
    startOAuth(p).then(
      (s) => {
        setPending(null);
        if (s) void navigate({ to: s.user.username ? "/" : "/username", search: { invite } });
      },
      (e: unknown) => {
        setPending(null);
        setError(e);
      },
    );
  };

  return (
    <div className="grid gap-3">
      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        <span className="h-px flex-1 bg-border" />
        or
        <span className="h-px flex-1 bg-border" />
      </div>
      {list.map((p) => (
        <Button
          key={p}
          type="button"
          variant="secondary"
          className="h-11"
          disabled={pending !== null}
          onClick={() => go(p)}
        >
          {pending === p ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <GoogleIcon className="size-[18px]" />
          )}
          Continue with {PROVIDER_LABEL[p]}
        </Button>
      ))}
      {pending && (
        <p className="text-center text-xs text-muted-foreground">
          Finish in your browser, then come back here.
        </p>
      )}
      <ErrorText error={error} />
    </div>
  );
}
