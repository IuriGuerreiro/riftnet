import { createServer } from "node:http";

const WAIT_MS = 5 * 60_000;
const DONE_PAGE =
  '<!doctype html><meta charset="utf-8"><title>Riftnet</title>' +
  '<p style="font-family:system-ui;margin:3rem">Done. You can close this tab and go back to Riftnet.</p>';

// WARN: listens on 127.0.0.1 only; the api accepts no other host for desktop redirects (RFC 8252).
export function oauthCommands(openExternal, waitMs = WAIT_MS) {
  let pending = null;

  function oauthLoopback({ startUrl }) {
    let url;
    try {
      url = new URL(String(startUrl));
    } catch {
      return Promise.reject(new Error("Invalid start URL"));
    }
    if (!/^https?:$/.test(url.protocol) || !/^\/auth\/oauth\/[a-z]+\/start$/.test(url.pathname)) {
      return Promise.reject(new Error("Invalid start URL"));
    }
    pending?.("cancelled");

    return new Promise((resolve, reject) => {
      const server = createServer((req, res) => {
        const target = new URL(req.url ?? "/", "http://127.0.0.1");
        if (target.pathname !== "/callback") {
          res.writeHead(404).end();
          return;
        }
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(DONE_PAGE);
        finish(() => resolve(target.search.slice(1)));
      });
      const timer = setTimeout(
        () => finish(() => reject(new Error("Timed out waiting for the browser"))),
        waitMs,
      );
      function finish(settle) {
        clearTimeout(timer);
        server.close();
        server.closeAllConnections();
        pending = null;
        settle();
      }
      pending = (why) => finish(() => reject(new Error(why)));

      server.on("error", (e) => finish(() => reject(e)));
      server.listen(0, "127.0.0.1", () => {
        const { port } = server.address();
        url.searchParams.set("redirect_uri", `http://127.0.0.1:${port}/callback`);
        Promise.resolve(openExternal(url.toString())).catch((e) => finish(() => reject(e)));
      });
    });
  }

  return {
    commands: { oauth_loopback: oauthLoopback },
    release: () => pending?.("cancelled"),
  };
}
