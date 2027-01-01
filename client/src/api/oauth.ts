import { useQuery } from "@tanstack/react-query";

import { pkcePair } from "../lib/pkce";
import { platform } from "../platform";
import { invoke } from "../platform/desktop";
import { useAuth } from "../stores/auth";
import { http } from "./http";
import type { Session } from "./types";

export type OAuthProvider = "google";

export const PROVIDER_LABEL: Record<OAuthProvider, string> = {
  google: "Google",
};

const VERIFIER_KEY = "riftnet.oauth.verifier";

export function providerLabel(name: string): string {
  return name in PROVIDER_LABEL ? PROVIDER_LABEL[name as OAuthProvider] : name;
}

const ERRORS: Record<string, string> = {
  cancelled: "Login was cancelled.",
  email_not_verified: "Your email isn't verified with that provider. Verify it there first.",
  account_exists:
    "An account with this email already exists. Log in with your password, verify your email in Settings, then try again.",
  use_password: "An account with this email already exists. Log in with your password instead.",
  provider_failed: "Couldn't finish logging in with that provider. Try again.",
  server_error: "Something went wrong on our side. Try again.",
};

export function oauthErrorMessage(code: string): string {
  return ERRORS[code] ?? "Login failed. Try again.";
}

export function useOAuthProviders() {
  return useQuery({
    queryKey: ["auth", "oauth-providers"],
    queryFn: () => http<{ providers: OAuthProvider[] }>("/auth/oauth/providers", { auth: false }),
    staleTime: 5 * 60_000,
  });
}

export async function exchangeOAuthCode(code: string, verifier: string): Promise<Session> {
  const session = await http<Session>("/auth/oauth/exchange", {
    method: "POST",
    auth: false,
    body: {
      code,
      code_verifier: verifier,
      device: { name: platform.deviceName, platform: platform.kind },
    },
  });
  useAuth.getState().setSession(session);
  return session;
}

export async function startOAuth(provider: OAuthProvider): Promise<Session | null> {
  const { verifier, challenge } = await pkcePair();
  const start = `${platform.httpUrl}/auth/oauth/${provider}/start?code_challenge=${challenge}`;
  if (platform.kind === "desktop") {
    const query = String(await invoke("oauth_loopback", { startUrl: start }));
    const params = new URLSearchParams(query);
    const code = params.get("code");
    if (!code) throw new Error(oauthErrorMessage(params.get("error") ?? ""));
    return exchangeOAuthCode(code, verifier);
  }
  sessionStorage.setItem(VERIFIER_KEY, verifier);
  const redirect = `${window.location.origin}/auth/callback`;
  window.location.assign(`${start}&redirect_uri=${encodeURIComponent(redirect)}`);
  return null;
}

export function storedVerifier(): string | null {
  return sessionStorage.getItem(VERIFIER_KEY);
}

export function clearStoredVerifier() {
  sessionStorage.removeItem(VERIFIER_KEY);
}
