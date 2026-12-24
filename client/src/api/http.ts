import { createHttp } from "@riftnet/client-shared/http";

import { platform } from "../platform";
import { useAuth } from "../stores/auth";

export { ApiError } from "@riftnet/client-shared/http";

function withRefreshLock<T>(fn: () => Promise<T>): Promise<T> {
  if (!("locks" in navigator)) return fn();
  return navigator.locks.request("auth-refresh", fn);
}

export const { http, freshAccessToken } = createHttp({
  baseUrl: platform.httpUrl,
  auth: useAuth,
  withLock: withRefreshLock,
});
