import type { Session } from "@riftnet/client-shared/api-types";
import { ApiError } from "@riftnet/client-shared/http";
import { useMutation, useQuery } from "@tanstack/react-query";
import { requireNativeModule } from "expo";

import { DEVICE } from "../config";
import { http, useAuth } from "./session";

const GoogleLogin = requireNativeModule<{
  getIdToken: (clientId: string, nonce: string) => Promise<string | null>;
}>("GoogleLogin");

export function useHasGoogleLogin(): boolean {
  const { data } = useQuery({
    queryKey: ["auth", "oauth-providers"],
    queryFn: () => http<{ providers: string[] }>("/auth/oauth/providers", { auth: false }),
    staleTime: 5 * 60_000,
  });
  return data?.providers.includes("google") ?? false;
}

async function pickAccount(clientId: string, nonce: string): Promise<string | null> {
  try {
    return await GoogleLogin.getIdToken(clientId, nonce);
  } catch (err) {
    console.warn("Google login failed", err);
    throw new ApiError(
      400,
      "google_unavailable",
      "Google login didn't work on this phone. Try again, or use your email.",
    );
  }
}

async function logIn(): Promise<Session | null> {
  const offer = await http<{ client_id: string; nonce: string }>("/auth/oauth/google/nonce", {
    method: "POST",
    auth: false,
  });
  const idToken = await pickAccount(offer.client_id, offer.nonce);
  if (idToken === null) return null;
  return http<Session>("/auth/oauth/google/token", {
    method: "POST",
    auth: false,
    body: { id_token: idToken, device: DEVICE },
  });
}

export function useGoogleLogin() {
  return useMutation({
    mutationFn: logIn,
    onSuccess: (session) => {
      if (session) useAuth.getState().setSession(session);
    },
  });
}
