import { ApiError } from "@adept/client-core/http";

export function errorText(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === "invalid_credentials") return "Wrong email or password.";
    return err.message;
  }
  if (err instanceof TypeError) return "Can't reach the server. Check your connection.";
  return "Something went wrong.";
}
