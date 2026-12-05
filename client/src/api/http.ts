import { createHttp } from "@adept/app-shared/http";

import { platform } from "../platform";
import { useAuth } from "../stores/auth";

export { ApiError } from "@adept/app-shared/http";

export const { http, freshAccessToken } = createHttp({
  baseUrl: platform.httpUrl,
  auth: useAuth,
  withLock: (fn) => ("locks" in navigator ? navigator.locks.request("auth-refresh", fn) : fn()),
});
