import { Link, useNavigate } from "@tanstack/react-router";
import { CircleAlert, Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import {
  clearStoredVerifier,
  exchangeOAuthCode,
  oauthErrorMessage,
  storedVerifier,
} from "@/api/oauth";
import { AuthShell } from "@/components/auth/AuthShell";
import { Alert, AlertDescription } from "@/components/ui/alert";

export function OAuthCallbackPage() {
  const navigate = useNavigate();
  const [params] = useState(() => {
    const q = new URLSearchParams(window.location.search);
    return { code: q.get("code"), verifier: storedVerifier(), error: q.get("error") ?? "" };
  });
  const [error, setError] = useState<string | null>(() =>
    params.code && params.verifier ? null : oauthErrorMessage(params.error),
  );
  const started = useRef(false);

  useEffect(() => {
    const { code, verifier } = params;
    if (started.current || !code || !verifier) return;
    started.current = true;
    clearStoredVerifier();
    exchangeOAuthCode(code, verifier).then(
      (s) => void navigate({ to: s.user.username ? "/" : "/username", replace: true }),
      (e: unknown) => setError(e instanceof Error ? e.message : "Login failed. Try again."),
    );
  }, [navigate, params]);

  return (
    <AuthShell
      title={error ? "Couldn't log you in" : "Logging you in"}
      subtitle={error ? "Nothing was changed." : "One moment."}
      footer={
        error ? (
          <Link to="/login" className="font-medium text-brand-text hover:underline">
            Back to login
          </Link>
        ) : undefined
      }
    >
      {error ? (
        <Alert variant="destructive" className="border-destructive/30 bg-destructive/10">
          <CircleAlert />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : (
        <Loader2 className="mx-auto size-6 animate-spin text-muted-foreground" />
      )}
    </AuthShell>
  );
}
