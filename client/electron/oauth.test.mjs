import { describe, expect, it } from "vitest";

import { oauthCommands } from "./oauth.mjs";

const START = "https://api.example.com/auth/oauth/google/start?code_challenge=c";

function opened() {
  let resolveUrl;
  const url = new Promise((r) => (resolveUrl = r));
  return { url, open: (u) => resolveUrl(u) };
}

describe("oauth_loopback", () => {
  it("adds a 127.0.0.1 redirect and returns the callback query", async () => {
    const browser = opened();
    const { commands } = oauthCommands(browser.open);
    const result = commands.oauth_loopback({ startUrl: START });

    const start = new URL(await browser.url);
    expect(start.searchParams.get("code_challenge")).toBe("c");
    const redirect = new URL(start.searchParams.get("redirect_uri"));
    expect(redirect.hostname).toBe("127.0.0.1");

    expect((await fetch(new URL("/favicon.ico", redirect))).status).toBe(404);
    const page = await fetch(`${redirect}?code=abc&x=1`);
    expect(page.status).toBe(200);
    await expect(result).resolves.toBe("code=abc&x=1");
  });

  it("refuses URLs that are not an oauth start", async () => {
    const { commands } = oauthCommands(() => undefined);
    await expect(commands.oauth_loopback({ startUrl: "file:///etc/passwd" })).rejects.toThrow();
    await expect(
      commands.oauth_loopback({ startUrl: "https://evil.example.com/other" }),
    ).rejects.toThrow();
  });

  it("cancels the previous wait when a new one starts", async () => {
    const { commands, release } = oauthCommands(() => undefined);
    const first = commands.oauth_loopback({ startUrl: START });
    const second = commands.oauth_loopback({ startUrl: START });
    await expect(first).rejects.toThrow("cancelled");
    release();
    await expect(second).rejects.toThrow("cancelled");
  });

  it("times out", async () => {
    const { commands } = oauthCommands(() => undefined, 50);
    await expect(commands.oauth_loopback({ startUrl: START })).rejects.toThrow("Timed out");
  });
});
