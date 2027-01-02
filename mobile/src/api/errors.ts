import { ApiError } from "@riftnet/client-shared/http";

export function errorText(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === "invalid_credentials") return "Wrong email or password.";
    if (err.status === 429) return "Too many tries. Wait a minute, then try again.";
    if (err.status >= 500) return "Riftnet is having trouble. Try again in a moment.";
    return err.message.charAt(0).toUpperCase() + err.message.slice(1);
  }
  return "Can't reach Riftnet. Check your connection.";
}
