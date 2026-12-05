import { createHttp } from "@adept/client-core/http";

import { platform } from "../platform";
import { useAuth } from "../stores/auth";

export { ApiError } from "@adept/client-core/http";

export const { http, freshAccessToken } = createHttp({
  baseUrl: platform.httpUrl,
  auth: useAuth,
  withLock: (fn) => ("locks" in navigator ? navigator.locks.request("auth-refresh", fn) : fn()),
});
